import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '@/api/client';
import type { LocalStore } from '@/core/db/local-store';
import { MemoryStore } from '@/core/db/memory-store';
import { NodeSqliteStore } from '@/core/db/testing/node-sqlite-store';
import { refreshMeOnForeground } from './foreground';
import { AuthService, ME_KEY, WAIT_WITH_COPY_MS, WAIT_WITHOUT_COPY_MS, type InviteAnswer } from './auth-service';
import { SecureSessionRecord } from './secure-session-record';
import { MemorySessionRecord } from './session-record';
import { redirectFor, type Area, type Me, type SessionState } from './session-state';
import { MemoryVault } from './token-vault';

const secure = vi.hoisted(() => ({ items: new Map<string, string>(), options: [] as unknown[] }));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async (key: string) => secure.items.get(key) ?? null,
  setItemAsync: async (key: string, value: string, options: unknown) => {
    secure.items.set(key, value);
    secure.options.push(options);
  },
  deleteItemAsync: async (key: string) => void secure.items.delete(key),
}));

type Person = 'a' | 'b' | 'coach';
const IDS: Record<Person, string> = {
  a: '00000000-0000-7000-8000-00000000000a',
  b: '00000000-0000-7000-8000-00000000000b',
  coach: '00000000-0000-7000-8000-00000000000c',
};
const PENDING: Me['termsPending'] = [{ docKind: 'terms', version: 1 }];

const meOf = (person: Person, termsPending: Me['termsPending'] = []): Me => {
  const roles = { admin: false, coach: person === 'coach', athlete: person !== 'coach' };
  return { user: { id: IDS[person], name: `Pessoa ${person}`, email: `${person}@exemplo.test`, roles }, roles, team: { name: 'Equipe Exemplo', accentHex: null }, termsPending };
};
const apiError = (status: number, code: string, retryAfterSec: number | null = null) =>
  Response.json({ error: { code, message: 'm', details: [], requestId: 'r', retryAfterSec } }, { status });

/** API de mentira: um token por login, com sessão que pode ser encerrada. */
class FakeApi {
  readonly tokens = new Map<string, Person>();
  readonly revoked = new Set<string>();
  readonly calls: { path: string; authorization: string | null }[] = [];
  readonly accepted: unknown[] = [];
  pending: Partial<Record<Person, Me['termsPending']>> = {};
  /** Troca a resposta de uma rota. Sem retorno, vale a resposta normal. */
  override: (path: string) => Promise<Response> | Response | undefined = () => undefined;
  private n = 0;

  readonly fetch = async (request: Request): Promise<Response> => {
    const path = `${request.method} ${new URL(request.url).pathname}`;
    const authorization = request.headers.get('authorization');
    this.calls.push({ path, authorization });
    const other = await this.override(path);
    if (other) return other;
    if (path === 'POST /v1/auth/login') {
      const { email, password } = (await request.json()) as { email: string; password: string };
      if (password !== 'certa') return apiError(401, 'AUTH_INVALID_CREDENTIALS', password === 'travada' ? 900 : null);
      const person = email as Person;
      this.n += 1;
      const token = `segredo-${person}-${this.n}`;
      this.tokens.set(token, person);
      const { user, team } = meOf(person);
      return Response.json({ token, user, team });
    }
    if (path === 'POST /v1/auth/invites/accept') {
      this.accepted.push(await request.json());
      this.tokens.set('segredo-convite', 'b');
      const { user, team } = meOf('b');
      return Response.json({ token: 'segredo-convite', user, team }, { status: 201 });
    }
    const token = authorization?.replace('Bearer ', '') ?? '';
    const person = this.tokens.get(token);
    if (!person) return apiError(401, 'AUTH_REQUIRED');
    if (this.revoked.has(token)) return apiError(401, 'AUTH_SESSION_REVOKED');
    if (path === 'GET /v1/me') return Response.json(meOf(person, this.pending[person]));
    if (path === 'POST /v1/auth/logout') {
      this.revoked.add(token);
      return new Response(null, { status: 204 });
    }
    return apiError(404, 'NOT_FOUND');
  };
}

const INVITE_CODE = '00000000-0000-7000-8000-000000000100.codigo-do-convite-que-nao-pode-vazar-000000';
const ANSWER: InviteAnswer = {
  token: INVITE_CODE, name: 'Pessoa b', password: 'senha-de-teste-10', birthDate: '1990-05-20', acceptedDocs: [{ docKind: 'terms', version: 1 }, { docKind: 'privacy', version: 1 }],
};

const offline = () => Promise.reject(new TypeError('Network request failed'));
const directory = mkdtempSync(join(tmpdir(), 'evo-auth-'));
afterAll(() => rmSync(directory, { recursive: true, force: true }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each<[string, () => LocalStore]>([
  ['MemoryStore', () => new MemoryStore()],
  ['node:sqlite', () => new NodeSqliteStore(mkdtempSync(join(directory, 'db-')))],
])('AuthService com %s', (_, makeStore) => {
  let api: FakeApi;
  let vault: MemoryVault;
  let record: MemorySessionRecord;
  let store: LocalStore;
  let auth: AuthService;

  /** Um `AuthService` novo sobre o mesmo cofre e o mesmo banco: é o aplicativo aberto de novo. */
  const newAuth = () => new AuthService({ client: createApiClient({ baseUrl: 'http://api.test', getToken: () => vault.get() }), vault, record, store, deviceLabel: 'Aparelho Exemplo' });
  const addUnsent = () => store.transaction(() => store.outbox.push({ entity: 'set', id: 's1', rev: 1, payload: '{"reps":5}' }));

  beforeEach(() => {
    api = new FakeApi();
    vi.stubGlobal('fetch', api.fetch);
    vault = new MemoryVault();
    record = new MemorySessionRecord();
    store = makeStore();
    auth = newAuth();
  });
  afterEach(() => store.close());

  it('login guarda o token só no vault e abre a sessão', async () => {
    const put = vi.spyOn(store, 'put');
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level));
    expect(await auth.login('a', 'certa')).toEqual({ ok: true });
    const token = await vault.get();
    expect(token).toBe('segredo-a-1');
    expect(auth.getState()).toEqual({ status: 'signedIn', me: meOf('a') });
    const visible = [auth.getState(), await record.get(), put.mock.calls, logs.map((spy) => spy.mock.calls)];
    expect(JSON.stringify(visible)).not.toContain(token);
  });

  it('login recusado devolve o motivo e o tempo de espera, sem guardar nada', async () => {
    expect(await auth.login('a', 'errada')).toEqual({ ok: false, reason: 'invalid', retryAfterSec: null });
    expect(await auth.login('a', 'travada')).toEqual({ ok: false, reason: 'invalid', retryAfterSec: 900 });
    api.override = () => apiError(429, 'RATE_LIMITED', 30);
    expect(await auth.login('a', 'certa')).toEqual({ ok: false, reason: 'limited', retryAfterSec: 30 });
    api.override = offline;
    expect(await auth.login('a', 'certa')).toEqual({ ok: false, reason: 'failed' });
    expect([await vault.get(), await record.get()]).toEqual([null, null]);
  });

  it('login sem resposta de /v1/me não entra: os termos seriam desconhecidos', async () => {
    api.override = (path) => (path === 'GET /v1/me' ? apiError(500, 'INTERNAL') : undefined);
    expect(await auth.login('a', 'certa')).toEqual({ ok: false, reason: 'failed' });
    expect(auth.getState().status).not.toBe('signedIn');
    expect(await vault.get()).toBeNull();
    await vi.waitFor(() => expect(api.revoked).toContain('segredo-a-1')); // a sessão não fica aberta no servidor
  });

  it('o aplicativo é só do aluno: treinador não entra e a sessão dele é encerrada', async () => {
    const open = vi.spyOn(store, 'open');
    expect(await auth.login('coach', 'certa')).toEqual({ ok: false, reason: 'notAthlete' });
    expect(await vault.get()).toBeNull();
    expect(open).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(api.revoked).toContain('segredo-coach-1'));
  });

  it('aceitar o convite cria a conta e entra nela, sem gravar nem registrar o código do convite', async () => {
    const put = vi.spyOn(store, 'put');
    const keep = vi.spyOn(vault, 'set');
    const note = vi.spyOn(record, 'set');
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level));
    expect(await auth.acceptInvite(ANSWER)).toEqual({ ok: true });
    expect(api.accepted).toEqual([{ ...ANSWER, client: 'mobile', deviceLabel: 'Aparelho Exemplo' }]);
    expect(auth.getState()).toEqual({ status: 'signedIn', me: meOf('b') });
    expect(await vault.get()).toBe('segredo-convite');
    const visible = JSON.stringify([auth.getState(), ...[put, keep, note, ...logs].map((spy) => spy.mock.calls)]);
    expect(visible).toContain('segredo-convite');
    for (const secret of [INVITE_CODE, ANSWER.password]) expect(visible).not.toContain(secret);
  });

  it('com um aluno conectado, o convite não é enviado e a conta dele continua aberta, com o registro não enviado', async () => {
    await auth.login('a', 'certa');
    await addUnsent();
    expect(await auth.acceptInvite(ANSWER)).toEqual({ ok: false, reason: 'otherAccount' });
    expect(api.accepted).toEqual([]);
    expect(auth.getState()).toEqual({ status: 'signedIn', me: meOf('a') });
    expect(await vault.get()).toBe('segredo-a-1');
    expect(await store.outbox.count()).toBe(1);

    // Sem banco ou sem cópia local, a sessão do aluno A ainda existe.
    vi.spyOn(store, 'open').mockRejectedValueOnce(new Error('LOCAL_DB_KEY_INVALID'));
    auth = newAuth();
    await auth.restore();
    expect(auth.getState().status).toBe('unavailable');
    expect(await auth.acceptInvite(ANSWER)).toEqual({ ok: false, reason: 'otherAccount' });
    expect(await vault.get()).toBe('segredo-a-1');
  });

  it.each<[string, () => Promise<unknown>]>([
    ['saída', () => auth.logout()],
    ['fim da sessão pela API', () => { api.revoked.add('segredo-a-1'); return auth.me(); }],
  ])('convite aceito depois de %s: as contas não se misturam, e o primeiro recupera o dele', async (_name, leave) => {
    await auth.login('a', 'certa');
    await addUnsent();
    await store.transaction(() => store.putRow('set', 's1', 1, { dono: 'a' }));
    await leave();
    expect(await auth.acceptInvite(ANSWER)).toEqual({ ok: true });
    expect(await store.getRows('set')).toEqual([]);
    expect(await store.outbox.count()).toBe(0);
    expect(JSON.stringify([auth.getState(), await store.get(ME_KEY), await record.get()])).not.toContain(IDS.a);

    await auth.logout();
    await auth.login('a', 'certa');
    expect(await store.getRows('set')).toEqual([{ id: 's1', rev: 1, data: { dono: 'a' } }]);
    expect(await store.outbox.count()).toBe(1);
  });

  it('convite aceito enquanto outra conta entra: a conta que entrou continua, e a sessão do convite é encerrada', async () => {
    let answer: (response: Response) => void = () => undefined;
    api.override = (path) => (path === 'POST /v1/auth/invites/accept' ? new Promise((resolve) => { answer = resolve; }) : undefined);
    const accepting = auth.acceptInvite(ANSWER);
    await vi.waitFor(() => expect(api.calls).toHaveLength(1));
    await auth.login('a', 'certa');
    const { user, team } = meOf('b');
    api.tokens.set('segredo-convite', 'b');
    answer(Response.json({ token: 'segredo-convite', user, team }, { status: 201 }));
    expect(await accepting).toEqual({ ok: false, reason: 'created' });
    expect(auth.getState()).toEqual({ status: 'signedIn', me: meOf('a') });
    expect(await vault.get()).toBe('segredo-a-1');
    await vi.waitFor(() => expect(api.revoked).toContain('segredo-convite'));
  });

  it('convite recusado diz o motivo; conta criada sem entrada não vira erro comum', async () => {
    api.override = () => apiError(410, 'TOKEN_INVALID');
    expect(await auth.acceptInvite(ANSWER)).toEqual({ ok: false, reason: 'refused', status: 410, code: 'TOKEN_INVALID', retryAfterSec: null });
    api.override = offline;
    expect(await auth.acceptInvite(ANSWER)).toEqual({ ok: false, reason: 'offline' });
    api.override = () => new Response('<html>Entre na rede</html>', { status: 200 });
    expect(await auth.acceptInvite(ANSWER)).toEqual({ ok: false, reason: 'failed' });
    api.override = () => Response.json({ ok: true });
    expect(await auth.acceptInvite(ANSWER)).toEqual({ ok: false, reason: 'failed' });
    api.override = (path) => (path === 'GET /v1/me' ? apiError(500, 'INTERNAL') : undefined);
    expect(await auth.acceptInvite(ANSWER)).toEqual({ ok: false, reason: 'created' });
    expect(auth.getState().status).not.toBe('signedIn');
    expect(await vault.get()).toBeNull();
  });

  it('logout limpa o vault, encerra a sessão na API e mantém os registros do aluno', async () => {
    await auth.login('a', 'certa');
    await addUnsent();
    await auth.logout();
    expect(auth.getState()).toEqual({ status: 'signedOut', ended: false });
    expect([await vault.get(), await record.get()]).toEqual([null, null]);
    await vi.waitFor(() => expect(api.revoked).toContain('segredo-a-1'));
    await store.open(IDS.a);
    expect(await store.outbox.count()).toBe(1);
    expect(await store.get(ME_KEY)).toBeNull();
  });

  it('logout sem internet também sai, e um login logo depois não perde a sessão nova', async () => {
    await auth.login('a', 'certa');
    api.override = (path) => (path === 'POST /v1/auth/logout' ? offline() : undefined);
    await auth.logout();
    expect(await vault.get()).toBeNull();
    api.override = () => undefined;

    await auth.login('a', 'certa');
    await auth.logout();
    await auth.login('a', 'certa');
    const logouts = api.calls.filter(({ path }) => path === 'POST /v1/auth/logout').map(({ authorization }) => authorization);
    expect(logouts).toEqual(['Bearer segredo-a-1', 'Bearer segredo-a-2']);
    expect(api.revoked).not.toContain(await vault.get());
    expect(auth.getState().status).toBe('signedIn');
  });

  it.each(['AUTH_SESSION_REVOKED', 'AUTH_REQUIRED'])('401 %s leva ao login e não apaga o banco local nem o vault', async (code) => {
    await auth.login('a', 'certa');
    await addUnsent();
    const wipe = vi.spyOn(store, 'wipe');
    const clear = vi.spyOn(vault, 'clear');
    api.override = () => apiError(401, code);
    expect(await auth.me()).toBe(false);

    const session = auth.getState();
    expect(session).toEqual({ status: 'signedOut', ended: true });
    expect(redirectFor(session as Extract<SessionState, { status: 'signedOut' }>, 'app')).toBe('/login');
    expect(wipe).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(await vault.get()).toBe('segredo-a-1');
    expect(await store.outbox.count()).toBe(1);

    // O mesmo aluno entra de novo e encontra o registro que não tinha sido enviado.
    api.override = () => undefined;
    await auth.login('a', 'certa');
    expect((await store.outbox.peek(10)).map(({ id }) => id)).toEqual(['s1']);
  });

  it('a sessão encerrada continua encerrada quando o aplicativo abre sem internet', async () => {
    await auth.login('a', 'certa');
    api.revoked.add('segredo-a-1');
    await auth.me();
    api.override = offline;
    auth = newAuth();
    await auth.restore();
    expect(auth.getState()).toEqual({ status: 'signedOut', ended: true });
  });

  it('abrir sem internet, com sessão, mantém o aluno dentro com a cópia local', async () => {
    await auth.login('a', 'certa');
    api.override = offline;
    auth = newAuth();
    await auth.restore();
    expect(auth.getState()).toEqual({ status: 'signedIn', me: meOf('a') });
    expect(await vault.get()).toBe('segredo-a-1');
  });

  it.each<[string, () => Response]>([
    ['erro 500', () => apiError(500, 'INTERNAL')],
    ['limite de chamadas', () => apiError(429, 'RATE_LIMITED', 10)],
    ['401 que não é da API', () => new Response('<html>Entre na rede</html>', { status: 401 })],
    ['página da rede no lugar da API', () => new Response('<html>Entre na rede</html>', { status: 200 })],
    ['JSON de outra origem', () => Response.json({ ok: true })],
  ])('%s não é sessão inválida', async (_name, answer) => {
    await auth.login('a', 'certa');
    api.override = answer;
    auth = newAuth();
    await auth.restore();
    expect(auth.getState()).toEqual({ status: 'signedIn', me: meOf('a') });
    expect(await record.get()).toEqual({ userId: IDS.a, ended: false });
  });

  it('API que não responde: a cópia local abre depois da espera curta, e a resposta atrasada vale', async () => {
    await auth.login('a', 'certa');
    let answer: (response: Response) => void = () => undefined;
    api.override = () => new Promise((resolve) => { answer = resolve; });
    auth = newAuth();
    vi.useFakeTimers();
    const restored = auth.restore();
    await vi.advanceTimersByTimeAsync(WAIT_WITH_COPY_MS - 1);
    expect(auth.getState().status).toBe('checking');
    await vi.advanceTimersByTimeAsync(1);
    await restored;
    expect(auth.getState()).toEqual({ status: 'signedIn', me: meOf('a') });
    vi.useRealTimers();
    answer(Response.json(meOf('a', PENDING)));
    await vi.waitFor(() => expect(auth.getState()).toEqual({ status: 'signedIn', me: meOf('a', PENDING) }));
  });

  it('sem cópia local e sem internet não entra nem expulsa: pede nova tentativa', async () => {
    await auth.login('a', 'certa');
    await store.transaction(() => store.del(ME_KEY));
    api.override = offline;
    auth = newAuth();
    await auth.restore();
    expect(auth.getState()).toEqual({ status: 'unavailable' });

    api.override = () => new Promise(() => undefined);
    vi.useFakeTimers();
    const restored = auth.restore();
    await vi.advanceTimersByTimeAsync(WAIT_WITHOUT_COPY_MS);
    await restored;
    expect(auth.getState()).toEqual({ status: 'unavailable' });
    vi.useRealTimers();

    api.override = () => undefined;
    await auth.restore();
    expect(auth.getState()).toEqual({ status: 'signedIn', me: meOf('a') });
  });

  it('sem sessão guardada, ou com o cofre indisponível, vai para o login', async () => {
    await auth.restore();
    expect(auth.getState()).toEqual({ status: 'signedOut', ended: false });
    await auth.login('a', 'certa');
    vi.spyOn(vault, 'get').mockRejectedValue(new Error('cofre indisponível'));
    auth = newAuth();
    await auth.restore();
    expect(auth.getState().status).toBe('signedOut');
  });

  it('banco local que não abre não vira sessão inválida', async () => {
    await auth.login('a', 'certa');
    vi.spyOn(store, 'open').mockRejectedValueOnce(new Error('LOCAL_DB_KEY_INVALID'));
    auth = newAuth();
    await auth.restore();
    expect(auth.getState()).toEqual({ status: 'unavailable' });
    expect(await vault.get()).toBe('segredo-a-1');
  });

  it('o usuário seguinte no mesmo aparelho nunca vê dado do anterior, e o anterior recupera o dele', async () => {
    await auth.login('a', 'certa');
    await addUnsent();
    await store.transaction(() => store.putRow('set', 's1', 1, { dono: 'a' }));
    api.revoked.add('segredo-a-1');
    await auth.me();

    const seen: SessionState[] = [];
    auth.subscribe(() => seen.push(auth.getState()));
    await auth.login('b', 'certa');
    expect(await store.getRows('set')).toEqual([]);
    expect(await store.outbox.count()).toBe(0);
    expect(JSON.stringify([seen, await store.get(ME_KEY)])).not.toContain(IDS.a);
    api.override = offline;
    auth = newAuth();
    await auth.restore();
    expect(auth.getState()).toEqual({ status: 'signedIn', me: meOf('b') });
    api.override = () => undefined;

    await auth.logout();
    await auth.login('a', 'certa');
    expect(await store.getRows('set')).toEqual([{ id: 's1', rev: 1, data: { dono: 'a' } }]);
    expect(await store.outbox.count()).toBe(1);
  });

  it('aplicativo morto no meio do login do segundo usuário não abre o banco do primeiro', async () => {
    await auth.login('a', 'certa');
    // O cofre falhou uma vez na abertura: o login aparece, mas o registro do aluno A continua válido.
    vi.spyOn(vault, 'get').mockRejectedValueOnce(new Error('cofre indisponível'));
    auth = newAuth();
    await auth.restore();
    expect(auth.getState().status).toBe('signedOut');
    expect(await record.get()).toEqual({ userId: IDS.a, ended: false });
    api.override = (path) => (path === 'GET /v1/me' ? new Promise(() => undefined) : undefined);
    void auth.login('b', 'certa');
    await vi.waitFor(async () => expect(await vault.get()).toBe('segredo-b-2'));

    api.override = offline;
    auth = newAuth();
    await auth.restore();
    expect(auth.getState().status).toBe('signedOut');
  });

  it('token que responde por outro usuário encerra a sessão em vez de misturar os dados', async () => {
    await auth.login('a', 'certa');
    await record.set({ userId: IDS.b, ended: false });
    auth = newAuth();
    await auth.restore();
    expect(auth.getState()).toEqual({ status: 'signedOut', ended: true });
  });

  it('resposta atrasada da sessão anterior não troca nem derruba a sessão nova', async () => {
    await auth.login('a', 'certa');
    const answers: ((response: Response) => void)[] = [];
    api.override = () => new Promise((resolve) => { answers.push(resolve); });
    const late = [auth.me(), auth.me()];
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    api.override = () => undefined;
    await auth.logout();
    await auth.login('b', 'certa');
    answers[0]?.(Response.json(meOf('a')));
    answers[1]?.(apiError(401, 'AUTH_SESSION_REVOKED'));
    expect(await Promise.all(late)).toEqual([false, false]);
    expect(auth.getState()).toEqual({ status: 'signedIn', me: meOf('b') });
    expect(await store.get(ME_KEY)).toContain(IDS.b);
  });

  it('termo pendente bloqueia a navegação, também sem internet, até a API confirmar o aceite', async () => {
    api.pending.a = PENDING;
    await auth.login('a', 'certa');
    const areas: Area[] = ['public', 'terms', 'app'];
    const targets = () => {
      const session = auth.getState();
      if (session.status !== 'signedIn') throw new Error(session.status);
      return areas.map((area) => redirectFor(session, area));
    };
    expect(targets()).toEqual(['/terms', null, '/terms']);

    api.override = offline;
    auth = newAuth();
    await auth.restore();
    expect(targets()).toEqual(['/terms', null, '/terms']);

    api.override = () => undefined;
    api.pending.a = [];
    expect(await auth.me()).toBe(true);
    expect(targets()).toEqual(['/hoje', '/hoje', null]);
  });

  it('aviso versão 2 publicado com o aplicativo aberto: ao voltar para a frente, a pessoa vai para os termos; sem internet, fica onde está', async () => {
    await auth.login('a', 'certa');
    const where = () => {
      const session = auth.getState();
      if (session.status !== 'signedIn') throw new Error(session.status);
      return redirectFor(session, 'app');
    };
    expect(where()).toBeNull();
    let listener: (status: string) => void = () => undefined;
    const remove = vi.fn();
    const stop = refreshMeOnForeground({ addEventListener: (_type, fn) => ((listener = fn), { remove }) }, () => auth.me());

    api.pending.a = [{ docKind: 'privacy', version: 2 }];
    listener('background');
    await new Promise((r) => setTimeout(r, 0));
    expect(where()).toBeNull(); // só a volta para a frente lê de novo

    api.override = offline;
    listener('active');
    await new Promise((r) => setTimeout(r, 0));
    expect(where()).toBeNull(); // sem internet, nada muda e a tela não trava

    api.override = () => undefined;
    listener('active');
    await vi.waitFor(() => expect(where()).toBe('/terms'));
    const session = auth.getState();
    expect(session.status === 'signedIn' && session.me.termsPending).toEqual([{ docKind: 'privacy', version: 2 }]);
    stop();
    expect(remove).toHaveBeenCalledOnce();
  });
});

it('sem sessão, só as telas públicas abrem', () => {
  const session = { status: 'signedOut', ended: false } as const;
  expect([redirectFor(session, 'public'), redirectFor(session, 'terms'), redirectFor(session, 'app')]).toEqual([null, '/login', '/login']);
});

it('node:sqlite: o token não aparece em nenhum arquivo do banco local', async () => {
  const folder = mkdtempSync(join(directory, 'token-'));
  const api = new FakeApi();
  vi.stubGlobal('fetch', api.fetch);
  const vault = new MemoryVault();
  const store = new NodeSqliteStore(folder);
  const auth = new AuthService({ client: createApiClient({ baseUrl: 'http://api.test', getToken: () => vault.get() }), vault, record: new MemorySessionRecord(), store });
  await auth.login('a', 'certa');
  await store.close();
  const files = readdirSync(folder).map((name) => readFileSync(join(folder, name), 'latin1'));
  expect(files.join()).toContain(IDS.a);
  expect(files.join()).not.toContain('segredo-a-1');
});

it('SecureSessionRecord usa só a chave evo_session, presa a este aparelho', async () => {
  const record = new SecureSessionRecord();
  expect(await record.get()).toBeNull();
  await record.set({ userId: IDS.a, ended: true });
  expect(await record.get()).toEqual({ userId: IDS.a, ended: true });
  expect([...secure.items.keys()]).toEqual(['evo_session']);
  expect(secure.options).toEqual([{ keychainAccessible: 6 }]);
  await record.clear();
  expect(secure.items.size).toBe(0);
});

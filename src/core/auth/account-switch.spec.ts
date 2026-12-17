import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '@/api/client';
import { createSyncApi } from '@/core/api/sync-api';
import type { LocalStore } from '@/core/db/local-store';
import { MemoryStore } from '@/core/db/memory-store';
import { NodeSqliteStore } from '@/core/db/testing/node-sqlite-store';
import { SyncEngine } from '@/core/sync/engine';
import { claimStore } from '@/core/sync/store-factory';
import { AuthService } from './auth-service';
import { MemorySessionRecord } from './session-record';
import { MemoryVault } from './token-vault';

// Troca de conta no mesmo aparelho (HIST-ET-019, ligação das telas): nenhum registro de uma conta sai com o token de outra.
type Person = 'a' | 'b';
const IDS: Record<Person, string> = { a: '00000000-0000-7000-8000-00000000000a', b: '00000000-0000-7000-8000-00000000000b' };
const roles = { admin: false, coach: false, athlete: true };
const meOf = (person: Person) => ({
  user: { id: IDS[person], name: `Aluno ${person}`, email: `${person}@exemplo.test`, roles }, roles, team: { name: 'Equipe Exemplo', accentHex: null }, termsPending: [],
});
const apiError = (status: number, code: string) => Response.json({ error: { code, message: 'm', details: [], requestId: 'r', retryAfterSec: null } }, { status });
const uuid = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

/** API de mentira: um token por login; guarda quem enviou cada lote. */
class FakeApi {
  readonly tokens = new Map<string, Person>();
  readonly revoked = new Set<string>();
  /** Cada lote recebido: o dono do token e os ids das operações. */
  readonly batches: { person: Person | null; ids: string[] }[] = [];
  down = false;
  private n = 0;

  readonly fetch = async (request: Request): Promise<Response> => {
    const path = `${request.method} ${new URL(request.url).pathname}`;
    if (path === 'POST /v1/auth/login') {
      const { email } = (await request.json()) as { email: Person };
      this.n += 1;
      const token = `segredo-${email}-${this.n}`;
      this.tokens.set(token, email);
      const { user, team } = meOf(email);
      return Response.json({ token, user, team });
    }
    if (this.down) throw new TypeError('Network request failed');
    const token = request.headers.get('authorization')?.replace('Bearer ', '') ?? '';
    const person = this.tokens.get(token) ?? null;
    if (path === 'POST /v1/sync/batch') {
      const { ops } = (await request.clone().json()) as { ops: { seq: number; entity: string; id: string; rev: number }[] };
      this.batches.push({ person, ids: ops.map(({ id }) => id) });
    }
    if (!person) return apiError(401, 'AUTH_REQUIRED');
    if (this.revoked.has(token)) return apiError(401, 'AUTH_SESSION_REVOKED');
    if (path === 'GET /v1/me') return Response.json(meOf(person));
    if (path === 'POST /v1/auth/logout') {
      this.revoked.add(token);
      return new Response(null, { status: 204 });
    }
    if (path === 'POST /v1/sync/batch') {
      const { ops } = (await request.json()) as { ops: { seq: number; entity: string; id: string; rev: number }[] };
      return Response.json({ results: ops.map(({ seq, entity, id, rev }) => ({ seq, entity, id, result: 'applied', action: 'remove', serverRev: rev })) });
    }
    return apiError(404, 'NOT_FOUND');
  };

  /** A API encerra todas as sessões de uma pessoa (por exemplo, troca de senha em outro aparelho). */
  revokeAll(person: Person) {
    for (const [token, owner] of this.tokens) if (owner === person) this.revoked.add(token);
  }
}

const directory = mkdtempSync(join(tmpdir(), 'evo-switch-'));
afterAll(() => rmSync(directory, { recursive: true, force: true }));
afterEach(() => vi.unstubAllGlobals());

describe.each<[string, () => LocalStore]>([
  ['MemoryStore', () => new MemoryStore()],
  ['node:sqlite', () => new NodeSqliteStore(mkdtempSync(join(directory, 'db-')))],
])('troca de conta no aparelho (%s)', (_, makeStore) => {
  let api: FakeApi;
  let vault: MemoryVault;
  let record: MemorySessionRecord;
  let store: LocalStore;
  let auth: AuthService;
  let client: ReturnType<typeof createApiClient>;
  /** Dono de cada registro gravado, para conferir cada lote recebido. */
  const ownerOf = new Map<string, Person>();
  let n = 0;

  beforeEach(() => {
    api = new FakeApi();
    vi.stubGlobal('fetch', api.fetch);
    vault = new MemoryVault();
    record = new MemorySessionRecord();
    store = makeStore();
    client = createApiClient({ baseUrl: 'http://api.test', getToken: () => vault.get() });
    auth = new AuthService({ client, vault, record, store });
    ownerOf.clear();
  });
  afterEach(() => store.close());

  const sessionUser = () => {
    const state = auth.getState();
    return state.status === 'signedIn' ? state.me.user.id : null;
  };
  /** O motor de envio como o `SyncProvider` o monta depois da entrada. */
  async function engineNow() {
    const { deviceId } = await claimStore(store, sessionUser() ?? '', () => uuid(9000 + ++n));
    return new SyncEngine({ store, api: createSyncApi(client), now: Date.now, newId: () => uuid(8000 + ++n), deviceId, sessionUserId: sessionUser, rnd: () => 0.5 });
  }
  async function recordSets(engine: SyncEngine, person: Person, first: number, count: number) {
    const session = uuid(first);
    ownerOf.set(session, person);
    await engine.record('session', session, { weekVersionId: uuid(700), dayIndex: 1, startedAt: new Date().toISOString(), finishedAt: null, effortRpe: null, note: null });
    for (let i = 1; i <= count; i++) {
      ownerOf.set(uuid(first + i), person);
      await engine.record('set', uuid(first + i), { sessionId: session, weekItemId: null, exerciseId: uuid(600), setNo: i, loadKg: 40, reps: 5, rpe: null, done: true, performedAt: new Date().toISOString() });
    }
  }
  /** A entra, grava sem internet e a API encerra a sessão dela. Os registros ficam no banco de A. */
  async function aLeavesRecordsBehind() {
    expect(await auth.login('a', 'certa')).toEqual({ ok: true });
    const engine = await engineNow();
    await recordSets(engine, 'a', 100, 3);
    api.down = true;
    await engine.flush();
    api.down = false;
    api.revokeAll('a');
    await engine.flush({ force: true });
    expect(auth.getState()).toEqual({ status: 'signedOut', ended: true });
    await engine.stop();
    expect(await store.outbox.count()).toBe(4);
  }
  /** Regra do critério 4: todo lote saiu com o token do dono de cada registro. */
  function expectNoCrossAccountBatch() {
    for (const batch of api.batches) for (const id of batch.ids) expect(ownerOf.get(id), `registro ${id}`).toBe(batch.person);
  }

  it('caso 2: a sessão que expira não apaga o banco; a mesma pessoa entra de novo sem pergunta e o envio volta', async () => {
    await aLeavesRecordsBehind();
    const before = api.batches.length; // o lote recusado com 401 levou o token antigo de A
    const confirm = vi.fn(async () => true);
    expect(await auth.login('a', 'certa', confirm)).toEqual({ ok: true });
    expect(confirm).not.toHaveBeenCalled();
    const engine = await engineNow();
    await engine.flush();
    expect(await store.outbox.count()).toBe(0);
    expect(api.batches.slice(before)).toEqual([{ person: 'a', ids: [uuid(100), uuid(101), uuid(102), uuid(103)] }]);
    expectNoCrossAccountBatch();
  });

  it('caso 3: outra conta com registros no aparelho; "Cancelar" cancela a entrada, nada é apagado nem enviado com o token novo', async () => {
    await aLeavesRecordsBehind();
    const before = api.batches.length;
    const confirm = vi.fn(async () => false);
    expect(await auth.login('b', 'certa', confirm)).toEqual({ ok: false, reason: 'cancelled' });
    expect(confirm).toHaveBeenCalledOnce();
    expect(auth.getState()).toEqual({ status: 'signedOut', ended: true });
    expect(await vault.get()).not.toMatch(/segredo-b/); // o token de B não ficou no aparelho
    expect(await record.get()).toEqual({ userId: IDS.a, ended: true });
    expect(api.batches).toHaveLength(before);
    await store.open(IDS.a);
    expect(await store.outbox.count()).toBe(4);
    expect(await store.getRows('set')).toHaveLength(3);
  });

  it('caso 3: sem quem responda à pergunta, a entrada é cancelada e nada é apagado', async () => {
    await aLeavesRecordsBehind();
    expect(await auth.login('b', 'certa')).toEqual({ ok: false, reason: 'cancelled' });
    await store.open(IDS.a);
    expect(await store.outbox.count()).toBe(4);
  });

  it('caso 3 e 4: "Apagar e entrar" apaga o banco de A; o envio de B só leva registros de B, com o token de B', async () => {
    await aLeavesRecordsBehind();
    const confirm = vi.fn(async () => true);
    expect(await auth.login('b', 'certa', confirm)).toEqual({ ok: true });
    expect(confirm).toHaveBeenCalledOnce();
    const engine = await engineNow();
    await recordSets(engine, 'b', 200, 2);
    await engine.flush();
    expect(api.batches.filter(({ person }) => person === 'b').flatMap(({ ids }) => ids)).toEqual([uuid(200), uuid(201), uuid(202)]);
    expectNoCrossAccountBatch();
    await store.open(IDS.a);
    expect(await store.outbox.count()).toBe(0);
    expect(await store.getRows('set')).toEqual([]);
  });

  it('caso 3: banco vazio (A saiu pela tela e o banco foi apagado): B entra sem pergunta e vira o dono', async () => {
    expect(await auth.login('a', 'certa')).toEqual({ ok: true });
    await store.wipe();
    await auth.logout();
    const confirm = vi.fn(async () => false);
    expect(await auth.login('b', 'certa', confirm)).toEqual({ ok: true });
    expect(confirm).not.toHaveBeenCalled();
    await engineNow();
    expect(await store.get('userId')).toBe(IDS.b);
  });

  it('caso 4: o motor de A, ainda vivo depois da troca, não envia a fila de A com o token de B', async () => {
    expect(await auth.login('a', 'certa')).toEqual({ ok: true });
    const engineA = await engineNow();
    await recordSets(engineA, 'a', 100, 2);
    api.down = true;
    await engineA.flush();
    api.down = false;
    api.revokeAll('a');
    await engineA.flush({ force: true }); // 401: a sessão de A acaba, o motor fica em needs-relogin
    expect(await auth.login('b', 'certa', async () => false)).toEqual({ ok: false, reason: 'cancelled' });
    expect(await auth.login('b', 'certa', async () => true)).toEqual({ ok: true });
    await engineA.flush({ force: true });
    await engineA.flushOnce({ force: true });
    expectNoCrossAccountBatch();
    expect(api.batches.filter(({ person }) => person === 'b')).toEqual([]);
  });
});

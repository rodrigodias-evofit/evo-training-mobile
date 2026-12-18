import { act, configure, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createElement } from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '@/api/client';
import { AuthService } from '@/core/auth/auth-service';
import { MemorySessionRecord } from '@/core/auth/session-record';
import { MemoryVault } from '@/core/auth/token-vault';
import { erasureNotice, wipeLocal } from '@/core/auth/wipe-local';
import { databaseName } from '@/core/db/local-store';
import { MemoryStore } from '@/core/db/memory-store';
import { NodeSqliteStore } from '@/core/db/testing/node-sqlite-store';
import { messages } from '@/core/i18n/messages.pt-BR';
import { markDeadNote } from '@/core/sync/outbox';
import { API, alerts, button, expectTouchTargets, isChecked, isOff, itHasTheSixStates, press, refused, type } from '@/test/screen';
import { server } from '@/test/setup';
import { AccessList, accessLine, appendPage } from './access-list';
import { countUnsent, createEraseFlow, eraseBlock } from './erase-state';
import { EraseScreen } from './erase-screen';
import { absoluteLink, failureLines, linkFailure, requestBlock, viewOf } from './export-state';
import { ExportScreen } from './export-screen';
import { meChange, MeScreen } from './me-screen';
import { NoticeScreen } from './notice-screen';
import { NOTICE_KEY, privacyApi, type AccessEvent, type ExportItem, type PrivacyNotice } from './privacy-api';

// Mesma folga dos testes de refeições (L-124): o React Native na web redesenha devagar com a suíte toda rodando.
configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 20_000 });

const t = messages.privacy;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const PASSWORD = 'senha-sentinela-27a9';
const SIG = 'a'.repeat(64);
const USER = '00000000-0000-7000-8000-00000000027a';
const uuid = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const LINK = `/v1/me/exports/${uuid(1)}/download?exp=1800000000&u=${uuid(100)}.${USER}&sig=${SIG}`;
// Depois de `findBy...`, o react-native-web ainda aplica `disabled` num efeito; o clique logo depois some (L-125).
const settle = () => act(async () => {});

const NOTICE: PrivacyNotice = {
  version: '2027-01', updatedAt: '2027-01-01', contact: { name: 'Contato de Privacidade', email: 'privacidade@exemplo.test' },
  sections: [{ title: 'Quais dados guardamos', body: 'Texto de teste.' }],
  consents: [{ kind: 'health', label: 'Dados de saúde', description: 'Guarda as suas lesões.' }],
};
const exportOf = (n: number, status: ExportItem['status'], change: Partial<ExportItem> = {}): ExportItem => ({
  id: uuid(n), status, createdAt: '2027-01-10T17:32:00.000Z', expiresAt: status === 'ready' ? '2027-01-12T17:32:00.000Z' : null,
  bytes: status === 'ready' ? 2_500_000 : null, failureCode: null, ...change,
});
const event = (n: number, scope: AccessEvent['scope'] = 'health', actorRole: AccessEvent['actorRole'] = 'coach'): AccessEvent => ({
  id: uuid(500 + n), at: new Date(Date.parse('2027-01-10T17:32:00.000Z') - n * 3_600_000).toISOString(), actorName: 'Treinador Exemplo', actorRole,
  action: scope === 'health' ? 'access.health_read' : 'access.photo_view', scope,
});

/** Tudo o que passou pelo console. Senha, link e dado pessoal não podem aparecer. */
function consoleSpy() {
  const lines: string[] = [];
  const keep = (...args: unknown[]) => void lines.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg) ?? '')).join(' '));
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation(keep);
  return lines;
}

let client: ApiClient;
beforeEach(() => {
  client = createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' });
});
afterEach(() => {
  vi.restoreAllMocks();
  erasureNotice.clear();
});

describe('regras da exportação', () => {
  it('estados da tela: em preparo, pronto, falhou e expirado', () => {
    expect(['queued', 'running', 'ready', 'failed', 'expired', 'deleted'].map((s) => viewOf(s as ExportItem['status'])))
      .toEqual(['preparing', 'preparing', 'ready', 'failed', 'expired', 'expired']);
  });

  it('pedir fica desligado sem internet e com outra cópia em preparo, com o motivo', () => {
    expect(requestBlock(true, [exportOf(1, 'ready')])).toBeNull();
    expect(requestBlock(false, [])).toBe(`Você está sem internet. ${t.export.offline}`);
    expect(requestBlock(true, [exportOf(1, 'running')])).toBe(t.export.preparing);
  });

  it('EXPORT_TOO_LARGE mostra o texto e o e-mail do aviso', () => {
    expect(failureLines('EXPORT_TOO_LARGE', 'privacidade@exemplo.test'))
      .toEqual(['Seus dados passam do limite. Fale com o contato de privacidade.', 'Contato de privacidade: privacidade@exemplo.test']);
    expect(failureLines('STUCK', null)).toEqual([t.export.failedOther]);
  });

  it('recusas da rota 99', () => {
    const refusal = (status: number, code: string) => ({ failure: 'error' as const, status, code, details: {}, retryAfterSec: null });
    expect(linkFailure(refusal(422, 'PASSWORD_INVALID'))).toEqual({ text: 'Senha incorreta.', reload: false });
    expect(linkFailure({ ...refusal(429, 'RATE_LIMITED'), failure: 'limited' })).toEqual({ text: 'Muitas tentativas. Tente de novo mais tarde.', reload: false });
    expect(linkFailure(refusal(409, 'CONFLICT')).reload).toBe(true);
    expect(linkFailure(refusal(404, 'NOT_FOUND'))).toEqual({ text: t.export.gone, reload: true });
  });

  it('o aparelho só abre o caminho da rota 100, na API configurada', () => {
    expect(absoluteLink('https://api.exemplo.test/', LINK)).toBe(`https://api.exemplo.test${LINK}`);
    expect(absoluteLink(API, 'https://outro.exemplo.test/arquivo.zip')).toBeNull();
    expect(absoluteLink(API, `${LINK}&x=1`)).toBeNull();
  });
});

describe('Baixar meus dados (rotas 97, 98 e 99)', () => {
  const opened: string[] = [];
  const exportConsent = vi.fn();
  const makeScreen = (change: { online?: boolean; store?: MemoryStore | null; openUrl?: (url: string) => Promise<unknown> } = {}) =>
    createElement(ExportScreen, {
      api: privacyApi(client), store: change.store ?? null, online: change.online ?? true, baseUrl: API,
      openUrl: change.openUrl ?? (async (url: string) => void opened.push(url)), onConsent: exportConsent,
    });
  const list = (...items: ExportItem[]) => server.use(http.get(`${API}/v1/me/exports`, () => HttpResponse.json({ items })));
  beforeEach(() => void (opened.length = 0));

  describe('seis estados', () => {
    itHasTheSixStates({
      path: '/v1/me/exports', makeScreen: () => makeScreen(), onConsent: exportConsent,
      empty: { body: { items: [] }, text: t.export.empty }, full: { body: { items: [exportOf(1, 'ready')] }, text: 'Estado: Pronto' }, offlineHelp: t.export.offline,
    });
  });

  it('mostra cada estado; em EXPORT_TOO_LARGE, o texto e o e-mail do aviso', async () => {
    list(exportOf(1, 'queued'), exportOf(2, 'ready'), exportOf(3, 'failed', { failureCode: 'EXPORT_TOO_LARGE' }), exportOf(4, 'expired'));
    server.use(http.get(`${API}/v1/privacy/notice`, () => HttpResponse.json(NOTICE)));
    const store = new MemoryStore();
    await store.open(USER);
    render(makeScreen({ store }));
    for (const text of ['Estado: Em preparo', 'Estado: Pronto', 'Estado: Falhou', 'Estado: Expirado', t.export.tooLarge]) expect(await screen.findByText(text)).toBeTruthy();
    expect(await screen.findByText('Contato de privacidade: privacidade@exemplo.test')).toBeTruthy();
    expect(screen.getByText('Disponível até 12/01/2027 às 14:32')).toBeTruthy();
    expect(screen.getByText('Tamanho: 2,5 MB')).toBeTruthy();
    // Com uma cópia em preparo, pedir outra fica desligado, com o motivo.
    expect(isOff(button(t.export.request))).toBe(true);
    expect(screen.getByText(t.export.preparing)).toBeTruthy();
    expect(JSON.parse((await store.get(NOTICE_KEY)) ?? 'null')?.contact.email).toBe('privacidade@exemplo.test');
    expectTouchTargets();
  });

  it('pede a cópia com Idempotency-Key nova e corpo vazio; 409 e 429 dizem o motivo', async () => {
    let items: ExportItem[] = [];
    const posts: { key: string | null; body: unknown }[] = [];
    let answer = () => HttpResponse.json({ exportId: uuid(9) }, { status: 202 });
    server.use(
      http.get(`${API}/v1/me/exports`, () => HttpResponse.json({ items })),
      http.post(`${API}/v1/me/exports`, async ({ request }) => {
        posts.push({ key: request.headers.get('Idempotency-Key'), body: await request.json() });
        const response = answer();
        if (response.status === 202) items = [exportOf(9, 'queued')];
        return response;
      }),
    );
    const first = render(makeScreen());
    await screen.findByText(t.export.empty);
    await settle();
    press(button(t.export.request));
    expect(await screen.findByText(t.export.requested)).toBeTruthy();
    expect(await screen.findByText('Estado: Em preparo')).toBeTruthy();
    expect(posts).toEqual([{ key: expect.stringMatching(UUID), body: {} }]);

    first.unmount();
    items = [];
    answer = () => refused(409, 'CONFLICT');
    render(makeScreen());
    await screen.findByText(t.export.empty);
    const again = button(t.export.request);
    await settle();
    press(again);
    await waitFor(() => expect(alerts()).toContain(t.export.preparing));
    answer = () => refused(429, 'RATE_LIMITED');
    await settle();
    press(again);
    await waitFor(() => expect(alerts()).toContain(t.export.dailyLimit));
    expect(new Set(posts.map(({ key }) => key)).size).toBe(posts.length);
  });

  it('sem internet: pedir e baixar ficam desligados, com o motivo', async () => {
    list(exportOf(1, 'ready'));
    render(makeScreen({ online: false }));
    await screen.findByText('Estado: Pronto');
    expect(screen.getByText(`Você está sem internet. ${t.export.offline}`)).toBeTruthy();
    expect(isOff(button(t.export.request))).toBe(true);
    expect(isOff(screen.getByRole('button', { name: /^Baixar a cópia/ }))).toBe(true);
  });

  it('baixar pede a senha; senha errada e 429 dizem o motivo; com a senha certa abre o link e não guarda nada', async () => {
    const logs = consoleSpy();
    const bodies: unknown[] = [];
    let answer: () => Response = () => refused(422, 'PASSWORD_INVALID');
    list(exportOf(1, 'ready'));
    server.use(http.post(`${API}/v1/me/exports/${uuid(1)}/link`, async ({ request }) => {
      bodies.push(await request.json());
      return answer();
    }));
    const store = new MemoryStore();
    await store.open(USER);
    render(makeScreen({ store }));
    await screen.findByText('Estado: Pronto');
    await settle();
    press(screen.getByRole('button', { name: 'Baixar a cópia pedida em 10/01/2027 às 14:32' }));
    const field = screen.getByLabelText(t.password) as HTMLInputElement;
    expect(field.type).toBe('password');
    expectTouchTargets();

    press(button(t.export.confirm));
    await waitFor(() => expect(alerts()).toContain(t.passwordRequired));
    expect(bodies).toEqual([]);

    type(t.password, PASSWORD);
    press(button(t.export.confirm));
    await waitFor(() => expect(alerts()).toContain('Senha incorreta.'));
    expect((screen.getByLabelText(t.password) as HTMLInputElement).value).toBe('');

    answer = () => refused(429, 'RATE_LIMITED');
    type(t.password, PASSWORD);
    await settle();
    press(button(t.export.confirm));
    await waitFor(() => expect(alerts()).toContain('Muitas tentativas. Tente de novo mais tarde.'));

    answer = () => HttpResponse.json({ url: LINK, expiresAt: '2027-01-10T17:37:00.000Z' });
    type(t.password, PASSWORD);
    await settle();
    press(button(t.export.confirm));
    expect(await screen.findByText(t.export.opened)).toBeTruthy();
    expect(opened).toEqual([`${API}${LINK}`]);
    expect(bodies).toEqual([{ password: PASSWORD }, { password: PASSWORD }, { password: PASSWORD }]);
    expect(screen.queryByLabelText(t.password)).toBeNull();
    // Nem a senha nem o link ficam no banco do aparelho ou no console.
    expect(await store.get(NOTICE_KEY)).toBeNull();
    expect(JSON.stringify(logs)).not.toMatch(new RegExp(`${PASSWORD}|${SIG}`));
  });

  it('o aparelho que não abre o link mostra o motivo', async () => {
    list(exportOf(1, 'ready'));
    server.use(http.post(`${API}/v1/me/exports/${uuid(1)}/link`, () => HttpResponse.json({ url: LINK, expiresAt: '2027-01-10T17:37:00.000Z' })));
    render(makeScreen({ openUrl: async () => Promise.reject(new Error('sem navegador')) }));
    await screen.findByText('Estado: Pronto');
    await settle();
    press(screen.getByRole('button', { name: /^Baixar a cópia/ }));
    type(t.password, PASSWORD);
    press(button(t.export.confirm));
    await waitFor(() => expect(alerts()).toContain(t.export.openFailed));
  });
});

describe('Quem acessou meus dados (rota 102)', () => {
  const accessConsent = vi.fn();
  const makeScreen = () => createElement(AccessList, { api: privacyApi(client), onConsent: accessConsent });

  describe('seis estados', () => {
    itHasTheSixStates({
      path: '/v1/me/access-history', makeScreen, onConsent: accessConsent,
      empty: { body: { items: [], nextCursor: null }, text: 'Ninguém acessou seus dados de saúde.' },
      full: { body: { items: [event(0)], nextCursor: null }, text: 'Treinador Exemplo (treinador) viu seus dados de saúde em 10/01/2027 às 14:32' },
      offlineHelp: t.access.offline,
    });
  });

  it('frases por tipo de acesso, sem id nem dado interno', () => {
    expect(accessLine(event(0))).toBe('Treinador Exemplo (treinador) viu seus dados de saúde em 10/01/2027 às 14:32');
    expect(accessLine(event(1, 'photo'))).toBe('Treinador Exemplo (treinador) abriu uma foto de refeição em 10/01/2027 às 13:32');
    expect(accessLine(event(2, 'album', 'admin'))).toBe('Treinador Exemplo (administrador) abriu uma foto do seu álbum em 10/01/2027 às 12:32');
    expect(accessLine(event(3, 'other'))).toBe('Treinador Exemplo (treinador) acessou seus dados em 10/01/2027 às 11:32');
    expect(appendPage([event(0), event(1)], [event(1), event(2)]).map(({ id }) => id)).toEqual([uuid(500), uuid(501), uuid(502)]);
  });

  it('"Carregar mais" lê a página seguinte pelo cursor, sem repetir linha', async () => {
    const queries: string[] = [];
    server.use(http.get(`${API}/v1/me/access-history`, ({ request }) => {
      const url = new URL(request.url);
      queries.push(url.search);
      if (url.searchParams.get('cursor') === 'c2') return HttpResponse.json({ items: [event(1), event(2, 'album')], nextCursor: null });
      return HttpResponse.json({ items: [event(0), event(1, 'photo')], nextCursor: 'c2' });
    }));
    render(makeScreen());
    await screen.findByText(accessLine(event(0)));
    expectTouchTargets();
    await settle();
    press(button(t.access.more));
    expect(await screen.findByText(accessLine(event(2, 'album')))).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: t.access.more })).toBeNull();
    expect(queries).toEqual(['?limit=20', '?limit=20&cursor=c2']);
  });

  it('falha ao carregar mais mantém a lista e mostra o motivo', async () => {
    server.use(http.get(`${API}/v1/me/access-history`, ({ request }) =>
      new URL(request.url).searchParams.has('cursor') ? HttpResponse.error() : HttpResponse.json({ items: [event(0)], nextCursor: 'c1' })));
    render(makeScreen());
    await screen.findByText(accessLine(event(0)));
    await settle();
    press(button(t.access.more));
    await waitFor(() => expect(alerts()[0]).toContain(messages.state.offline));
    expect(screen.getByText(accessLine(event(0)))).toBeTruthy();
  });
});

describe('Aviso de privacidade (rota 103)', () => {
  const noticeConsent = vi.fn();
  describe('seis estados', () => {
    itHasTheSixStates({
      path: '/v1/privacy/notice', makeScreen: () => createElement(NoticeScreen, { api: privacyApi(client), store: null, onConsent: noticeConsent }), onConsent: noticeConsent,
      empty: { body: { ...NOTICE, sections: [] }, text: t.notice.empty }, full: { body: NOTICE, text: 'Quais dados guardamos' }, offlineHelp: t.notice.offline,
    });
  });

  it('com internet guarda a cópia; sem internet mostra a última cópia e o contato', async () => {
    const store = new MemoryStore();
    await store.open(USER);
    server.use(http.get(`${API}/v1/privacy/notice`, () => HttpResponse.json(NOTICE)));
    const first = render(createElement(NoticeScreen, { api: privacyApi(client), store, onConsent: vi.fn() }));
    expect(await screen.findByText('Quais dados guardamos')).toBeTruthy();
    expect(screen.queryByText(t.notice.savedCopy)).toBeNull();
    first.unmount();

    server.use(http.get(`${API}/v1/privacy/notice`, () => HttpResponse.error()));
    render(createElement(NoticeScreen, { api: privacyApi(client), store, onConsent: vi.fn() }));
    expect(await screen.findByText(t.notice.savedCopy)).toBeTruthy();
    for (const text of ['Quais dados guardamos', 'Versão 2027-01, de 01/01/2027', 'Dados de saúde', 'Contato de Privacidade, privacidade@exemplo.test']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
  });
});

describe('Meus dados pessoais (rota 8)', () => {
  const me = { name: 'Aluno Exemplo', email: 'aluno.exemplo@exemplo.test' };
  const form = { ...me, birthDate: '', password: '' };
  const now = new Date('2027-01-10T12:00:00Z');

  it('nome sem senha; e-mail e data de nascimento pedem a senha', () => {
    expect(meChange({ ...form, name: 'Aluno Novo' }, me, now)).toEqual({ ok: true, change: { name: 'Aluno Novo' } });
    expect(meChange({ ...form, email: 'novo@exemplo.test' }, me, now)).toMatchObject({ ok: false, field: 'password', text: t.me.passwordNeeded });
    expect(meChange({ ...form, email: 'novo@exemplo.test', password: PASSWORD }, me, now))
      .toEqual({ ok: true, change: { email: 'novo@exemplo.test', currentPassword: PASSWORD } });
    expect(meChange({ ...form, birthDate: '20/05/1990', password: PASSWORD }, me, now))
      .toEqual({ ok: true, change: { birthDate: '1990-05-20', currentPassword: PASSWORD } });
    expect(meChange({ ...form, birthDate: '31/02/1990' }, me, now)).toMatchObject({ field: 'birthDate', text: messages.dates.invalid });
    expect(meChange({ ...form, birthDate: '11/01/2027' }, me, now)).toMatchObject({ field: 'birthDate', text: messages.dates.future });
    expect(meChange({ ...form, email: 'sem-arroba' }, me, now)).toMatchObject({ field: 'email' });
    expect(meChange({ ...form, name: ' ' }, me, now)).toMatchObject({ field: 'name' });
    expect(meChange(form, me, now)).toMatchObject({ field: 'nothing', text: t.me.nothing });
  });

  it('senha errada, e-mail em uso e menor de 18 dizem o motivo; com sucesso a senha sai do campo', async () => {
    const bodies: unknown[] = [];
    let answer: () => Response = () => refused(422, 'PASSWORD_INVALID');
    server.use(http.patch(`${API}/v1/me`, async ({ request }) => {
      bodies.push(await request.json());
      return answer();
    }));
    const onSaved = vi.fn();
    render(createElement(MeScreen, { api: privacyApi(client), me, online: true, onSaved }));
    expectTouchTargets();
    expect((screen.getByLabelText(t.password) as HTMLInputElement).type).toBe('password');
    type(t.me.email, 'novo@exemplo.test');
    type(t.password, PASSWORD);
    press(button(t.me.save));
    await waitFor(() => expect(alerts()).toContain('Senha incorreta.'));
    expect((screen.getByLabelText(t.password) as HTMLInputElement).value).toBe('');

    for (const [response, text] of [
      [() => refused(409, 'EMAIL_IN_USE'), t.me.emailInUse], [() => refused(422, 'AGE_UNDER_18'), t.me.under18],
      [() => refused(429, 'RATE_LIMITED'), t.tooMany],
    ] as const) {
      answer = response;
      type(t.password, PASSWORD);
      await settle();
      press(button(t.me.save));
      await waitFor(() => expect(alerts()).toContain(text));
    }

    answer = () => HttpResponse.json({ user: { id: USER, name: me.name, email: 'novo@exemplo.test', roles: { admin: false, coach: false, athlete: true } }, roles: { admin: false, coach: false, athlete: true }, team: { name: 'Equipe Exemplo', accentHex: null }, termsPending: [] });
    type(t.password, PASSWORD);
    await settle();
    press(button(t.me.save));
    expect(await screen.findByText(t.me.savedEmail)).toBeTruthy();
    expect(onSaved).toHaveBeenCalledOnce();
    expect(bodies.at(-1)).toEqual({ email: 'novo@exemplo.test', currentPassword: PASSWORD });
    expect((screen.getByLabelText(t.password) as HTMLInputElement).value).toBe('');
  });

  it('sem internet, salvar fica desligado com o motivo', () => {
    render(createElement(MeScreen, { api: privacyApi(client), me, online: false, onSaved: vi.fn() }));
    expect(isOff(button(t.me.save))).toBe(true);
    expect(screen.getByText(`Você está sem internet. ${t.me.offline}`)).toBeTruthy();
  });
});

describe('Apagar minha conta (rota 101) e limpeza do aparelho', () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  /** Aluno conectado com um banco `node:sqlite` (o mesmo SQL do aparelho), com dado, pacote e fila. */
  async function signedIn() {
    const dir = mkdtempSync(join(tmpdir(), 'evo-privacy-'));
    dirs.push(dir);
    const store = new NodeSqliteStore(dir);
    const vault = new MemoryVault();
    const record = new MemorySessionRecord();
    const me = {
      user: { id: USER, name: 'Aluno Exemplo', email: 'aluno.exemplo@exemplo.test', roles: { admin: false, coach: false, athlete: true } },
      roles: { admin: false, coach: false, athlete: true }, team: { name: 'Equipe Exemplo', accentHex: null }, termsPending: [],
    };
    server.use(
      http.post(`${API}/v1/auth/login`, () => HttpResponse.json({ token: 'token-de-teste', user: me.user, team: me.team })),
      http.get(`${API}/v1/me`, () => HttpResponse.json(me)),
      http.post(`${API}/v1/auth/logout`, () => refused(401, 'AUTH_SESSION_REVOKED')),
    );
    const auth = new AuthService({ client, vault, record, store });
    expect(await auth.login('aluno.exemplo@exemplo.test', 'outra-senha')).toEqual({ ok: true });
    await store.transaction(async () => {
      await store.put('pack.v1', JSON.stringify({ athlete: { name: 'Aluno Exemplo' } }));
      await store.putRow('measurement', uuid(1), 1, { weightKg: 80 });
      await store.outbox.push({ entity: 'measurement', id: uuid(1), rev: 1, payload: '{"weightKg":80}' });
      await store.outbox.push({ entity: 'meal', id: uuid(2), rev: 1, payload: '{"description":"refeicao-sentinela-7f3a"}' });
      await markDeadNote(store, { seq: 2, entity: 'meal', id: uuid(2) }, 'formato', 0);
    });
    const file = join(dir, databaseName(createHash('sha256').update(USER).digest('hex')));
    const count = () => {
      const db = new DatabaseSync(file);
      try {
        return ['kv', 'rows', 'outbox'].map((table) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n);
      } finally {
        db.close();
      }
    };
    return { store, vault, record, auth, count, file };
  }

  it('o aviso, a senha e o aceite: sem internet o botão fica desligado; sem senha ou sem aceite nada sai', () => {
    expect(eraseBlock({ online: false, password: PASSWORD, understood: true })).toBe(`Você está sem internet. ${t.erase.offline}`);
    expect(eraseBlock({ online: true, password: '', understood: true })).toBe(t.passwordRequired);
    expect(eraseBlock({ online: true, password: PASSWORD, understood: false })).toBe(t.erase.understandRequired);
    expect(eraseBlock({ online: true, password: PASSWORD, understood: true })).toBeNull();
  });

  function renderErase(d: Awaited<ReturnType<typeof signedIn>>, change: { online?: boolean } = {}) {
    const engine = { stop: vi.fn(async () => undefined) };
    const restart = vi.fn();
    const bodies: { key: string | null; body: unknown }[] = [];
    let answer: () => Response = () => HttpResponse.json({ deletionId: uuid(77) }, { status: 202 });
    server.use(http.post(`${API}/v1/me/deletion`, async ({ request }) => {
      bodies.push({ key: request.headers.get('Idempotency-Key'), body: await request.json() });
      return answer();
    }));
    const flow = createEraseFlow({
      store: d.store, engine, restart, send: (password) => privacyApi(client).requestDeletion(password),
      wipe: async () => void (await wipeLocal({ engine, store: d.store, signOut: () => d.auth.logout() })),
    });
    render(createElement(EraseScreen, { flow, online: change.online ?? true, unsent: () => countUnsent(d.store) }));
    return { engine, restart, bodies, answer: (next: () => Response) => void (answer = next) };
  }

  it('sem internet: o botão fica desligado, com o motivo', async () => {
    const d = await signedIn();
    renderErase(d, { online: false });
    expect(isOff(button(t.erase.submit))).toBe(true);
    expect(screen.getByText(`Você está sem internet. ${t.erase.offline}`)).toBeTruthy();
  });

  it('senha errada e 429: nada é apagado no aparelho e o envio volta', async () => {
    const d = await signedIn();
    const r = renderErase(d);
    expect(await screen.findByText(t.erase.unsent(2))).toBeTruthy();
    expectTouchTargets();
    expect((screen.getByLabelText(t.password) as HTMLInputElement).type).toBe('password');

    press(button(t.erase.submit));
    await waitFor(() => expect(alerts()).toContain(t.passwordRequired));
    type(t.password, PASSWORD);
    press(button(t.erase.submit));
    await waitFor(() => expect(alerts()).toContain(t.erase.understandRequired));
    expect(r.bodies).toEqual([]);
    expect(r.engine.stop).not.toHaveBeenCalled();

    press(screen.getByRole('checkbox', { name: t.erase.understand }));
    expect(isChecked(screen.getByRole('checkbox', { name: t.erase.understand }))).toBe(true);
    r.answer(() => refused(422, 'PASSWORD_INVALID'));
    await settle();
    press(button(t.erase.submit));
    // Há registro não enviado: a tela pergunta antes de pedir.
    const question = await screen.findByRole('alertdialog');
    expect(question.getAttribute('aria-label')).toBe(t.erase.question(2));
    expect(r.engine.stop).toHaveBeenCalledOnce();
    press(button(t.erase.go));
    await waitFor(() => expect(alerts()).toContain('Senha incorreta.'));
    expect(r.restart).toHaveBeenCalledOnce();
    expect((screen.getByLabelText(t.password) as HTMLInputElement).value).toBe('');

    r.answer(() => refused(429, 'RATE_LIMITED'));
    type(t.password, PASSWORD);
    await settle();
    press(button(t.erase.submit));
    await settle();
    press(await screen.findByRole('button', { name: t.erase.go }));
    await waitFor(() => expect(alerts()).toContain('Muitas tentativas. Tente de novo mais tarde.'));
    expect(d.count()).toEqual([expect.any(Number), 1, 2]);
    expect(await d.vault.get()).toBe('token-de-teste');
    expect(d.auth.getState().status).toBe('signedIn');
  });

  it('"Não apagar" religa o envio e não chama a API', async () => {
    const d = await signedIn();
    const r = renderErase(d);
    type(t.password, PASSWORD);
    press(screen.getByRole('checkbox', { name: t.erase.understand }));
    press(button(t.erase.submit));
    await screen.findByRole('alertdialog');
    await settle();
    press(button(t.erase.stay));
    expect(r.restart).toHaveBeenCalledOnce();
    expect(r.bodies).toEqual([]);
    expect((screen.getByLabelText(t.password) as HTMLInputElement).value).toBe('');
  });

  it('com 202: banco local (0 linhas), fila e sessão apagados; a senha nunca foi gravada nem registrada; o login avisa o pedido', async () => {
    const logs = consoleSpy();
    const d = await signedIn();
    expect(d.count()[1]).toBe(1);
    expect(d.count()[2]).toBe(2);
    const r = renderErase(d);
    type(t.password, PASSWORD);
    press(screen.getByRole('checkbox', { name: t.erase.understand }));
    await settle();
    press(button(t.erase.submit));
    await settle();
    press(await screen.findByRole('button', { name: t.erase.go }));
    await waitFor(() => expect(d.auth.getState()).toEqual({ status: 'signedOut', ended: false }));

    expect(r.bodies).toEqual([{ key: expect.stringMatching(UUID), body: { password: PASSWORD } }]);
    expect(d.count()).toEqual([0, 0, 0]);
    expect(await d.vault.get()).toBeNull();
    expect(await d.record.get()).toBeNull();
    expect(erasureNotice.get()).toBe(true);
    expect(readFileSync(d.file).includes(Buffer.from(PASSWORD))).toBe(false);
    expect(JSON.stringify(logs)).not.toContain(PASSWORD);
  });

  it('wipeLocal para o envio, apaga o banco, os arquivos e a sessão, nesta ordem', async () => {
    const steps: string[] = [];
    const store = new MemoryStore();
    await store.open(USER);
    await store.transaction(() => store.putRow('meal', uuid(3), 1, { description: 'refeicao-sentinela-7f3a' }));
    const wipe = store.wipe.bind(store);
    vi.spyOn(store, 'wipe').mockImplementation(async () => {
      steps.push('wipe');
      await wipe();
    });
    const wiped = await wipeLocal({
      engine: { stop: async () => void steps.push('stop') }, store,
      clearFiles: async () => void steps.push('files'), signOut: async () => void steps.push('signOut'),
    });
    expect(wiped).toBe(true);
    expect(steps).toEqual(['stop', 'wipe', 'files', 'signOut']);
    expect(await store.getRows('meal')).toEqual([]);
  });

  it('banco que recusa a limpeza: tenta de novo e a sessão sai do aparelho mesmo assim', async () => {
    const store = new MemoryStore();
    await store.open(USER);
    vi.spyOn(store, 'wipe').mockRejectedValue(new Error('LOCAL_STORE_CLOSED'));
    const signOut = vi.fn(async () => undefined);
    expect(await wipeLocal({ engine: null, store, signOut })).toBe(false);
    expect(store.wipe).toHaveBeenCalledTimes(2);
    expect(signOut).toHaveBeenCalledOnce();
  });
});

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type APIRequestContext } from '@playwright/test';

interface Schema {
  $ref?: string;
  type?: string | string[];
  const?: unknown;
  enum?: unknown[];
  format?: string;
  required?: string[];
  properties?: Record<string, Schema>;
  items?: Schema;
  prefixItems?: Schema[];
  anyOf?: Schema[];
}
interface Contract {
  paths: Record<string, Record<string, { responses: Record<string, { content?: Record<string, { schema: Schema }>; 'x-details-item'?: Schema }> }>>;
  components: { schemas: Record<string, Schema> };
}

const API = 'http://127.0.0.1:4316';
const contract = JSON.parse(readFileSync('contract/openapi.json', 'utf8')) as Contract;
const FORMATS: Record<string, RegExp> = {
  uuid: /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,
  'date-time': /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/,
  date: /^\d{4}-\d\d-\d\d$/,
};

const typeOf = (value: unknown) =>
  value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value;

/** Lista as diferenças entre o valor e o esquema. Campo fora do contrato também é diferença. */
function differences(schema: Schema, value: unknown, at = '$'): string[] {
  if (schema.$ref) return differences(contract.components.schemas[schema.$ref.split('/').pop()!]!, value, at);
  // Basta servir a uma das formas. Se nenhuma serve, mostra as diferenças da que chegou mais perto.
  if (schema.anyOf) return schema.anyOf.map((one) => differences(one, value, at)).sort((a, b) => a.length - b.length)[0] ?? [];
  if ('const' in schema && schema.const !== value) return [`${at}: ${JSON.stringify(value)}`];
  const types = schema.type ? [schema.type].flat() : [];
  // O contrato escreve o campo que aceita nulo como `type: [x, 'null']`, e não repete o nulo em `enum`.
  if (value === null && types.includes('null')) return [];
  if (schema.enum && !schema.enum.includes(value)) return [`${at}: ${JSON.stringify(value)} fora da lista`];
  if (types.length > 0 && !types.includes(typeOf(value)) && !(types.includes('number') && typeOf(value) === 'integer')) return [`${at}: tipo ${typeOf(value)}`];
  if (schema.format && typeof value === 'string' && !FORMATS[schema.format]?.test(value)) return [`${at}: formato ${schema.format}`];
  if (Array.isArray(value)) return value.flatMap((item, i) => differences(schema.prefixItems?.[i] ?? schema.items ?? {}, item, `${at}[${i}]`));
  if (typeOf(value) !== 'object' || !schema.properties) return [];
  const fields = value as Record<string, unknown>;
  return [
    ...(schema.required ?? []).filter((key) => !(key in fields)).map((key) => `${at}.${key}: falta`),
    ...Object.entries(fields).flatMap(([key, item]) => {
      const property = schema.properties?.[key];
      return property ? differences(property, item, `${at}.${key}`) : [`${at}.${key}: não existe no contrato`];
    }),
  ];
}

/** Devolve uma função que chama a rota e confere o status e o corpo com o contrato. */
function caller(request: APIRequestContext, getToken = () => '') {
  return async (method: string, path: string, status: number, data?: unknown, template = path) => {
    const token = getToken();
    const headers = token ? { authorization: `Bearer ${token}` } : undefined;
    const response = await request.fetch(API + path, { method, data, headers });
    const name = `${method} ${path} ${status}`;
    expect(response.status(), name).toBe(status);
    const declared = contract.paths[template]?.[method.toLowerCase()]?.responses[status];
    expect(declared, `${name} está no contrato`).toBeTruthy();
    const schema = declared?.content?.['application/json']?.schema;
    if (!schema) {
      expect(await response.text(), name).toBe('');
      return null;
    }
    const body = await response.json();
    expect(differences(schema, body), name).toEqual([]);
    const details = declared?.['x-details-item'];
    if (details && body.error.code !== 'VALIDATION_FAILED') {
      expect(body.error.details, name).toHaveLength(1);
      expect(differences(details, body.error.details[0]), name).toEqual([]);
    }
    return body;
  };
}

test('a API de mentira responde no formato exato do contrato', async ({ request }) => {
  await request.post(`${API}/__reset`);
  let token = '';
  const call = caller(request, () => token);

  const credentials = { email: 'novo@exemplo.test', password: 'senha-de-teste-10', client: 'mobile' };
  const one = '/v1/me/sessions/{sessionId}';
  await call('GET', '/healthz', 200);
  await call('POST', '/v1/auth/login', 400, { email: 'novo@exemplo.test' });
  await call('POST', '/v1/auth/login', 401, { ...credentials, password: 'errada' });
  const locked = await call('POST', '/v1/auth/login', 401, { ...credentials, email: 'travado@exemplo.test' });
  expect(locked.error.retryAfterSec).toBe(900);
  await call('GET', '/v1/me', 401);

  const other = await call('POST', '/v1/auth/login', 200, { ...credentials, client: 'web', deviceLabel: 'Navegador de teste' });
  ({ token } = await call('POST', '/v1/auth/login', 200, credentials));
  expect(token).toMatch(/^[0-9a-f-]{36}\.[\w-]{43}$/);
  expect((await call('GET', '/v1/me', 200)).termsPending).toHaveLength(2);
  await call('GET', '/v1/me/terms', 200);
  await call('POST', '/v1/me/terms-acceptances', 422, { docKind: 'terms', version: 99 });
  for (const docKind of ['terms', 'privacy']) await call('POST', '/v1/me/terms-acceptances', 204, { docKind, version: 1 });
  await call('GET', '/v1/me/terms', 200);
  expect((await call('GET', '/v1/me', 200)).termsPending).toEqual([]);

  const devices = (await call('GET', '/v1/me/sessions', 200)) as { id: string; current: boolean }[];
  expect(devices).toHaveLength(2);
  await call('DELETE', `/v1/me/sessions/${devices.find(({ current }) => !current)!.id}`, 204, undefined, one);
  await call('DELETE', '/v1/me/sessions/00000000-0000-7000-8000-0000000000ff', 404, undefined, one);
  await call('DELETE', '/v1/me/sessions', 204);
  const current = token;
  token = other.token;
  expect((await call('GET', '/v1/me', 401)).error.code).toBe('AUTH_SESSION_REVOKED');
  token = current;
  await call('POST', '/v1/auth/logout', 204);
  expect((await call('GET', '/v1/me', 401)).error.code).toBe('AUTH_SESSION_REVOKED');
});

test('convite e redefinição de senha respondem no formato exato do contrato', async ({ request }) => {
  await request.post(`${API}/__reset`);
  const call = caller(request);
  const code = (name: string) => `00000000-0000-7000-8000-000000000100.${name.padEnd(43, '0')}`;

  const inspect = '/v1/auth/invites/inspect';
  await call('POST', inspect, 400, {});
  await call('POST', inspect, 410, { token: code('convite-usado') });
  const invite = await call('POST', inspect, 200, { token: code('convite-aluno') });
  expect(invite.roles.athlete).toBe(true);
  expect(invite.documents).toHaveLength(2);
  expect((await call('POST', inspect, 200, { token: code('convite-treinador') })).roles.athlete).toBe(false);

  const accept = '/v1/auth/invites/accept';
  const answer = {
    token: code('convite-aluno'), name: 'Aluno Convidado', password: 'senha-de-teste-10', birthDate: '1990-05-20', client: 'mobile',
    acceptedDocs: [{ docKind: 'terms', version: 1 }, { docKind: 'privacy', version: 1 }],
  };
  await call('POST', accept, 400, {});
  await call('POST', accept, 410, { ...answer, token: code('convite-usado') });
  await call('POST', accept, 409, { ...answer, token: code('convite-email-em-uso') });
  for (const [change, expected] of [
    [{ acceptedDocs: [] }, 'VALIDATION_FAILED'], [{ birthDate: undefined }, 'VALIDATION_FAILED'],
    [{ birthDate: `${new Date().getFullYear() - 17}-01-01` }, 'AGE_UNDER_18'], [{ password: 'curta' }, 'PASSWORD_WEAK'],
  ] as const) {
    expect((await call('POST', accept, 422, { ...answer, ...change })).error.code).toBe(expected);
  }
  const session = await call('POST', accept, 201, answer); // as recusas acima não consumiram o convite
  expect(session.user.name).toBe('Aluno Convidado');
  await call('POST', accept, 410, answer);

  const ask = '/v1/auth/password-reset/request';
  const confirm = '/v1/auth/password-reset/confirm';
  const change = { token: code('redefinicao'), newPassword: 'senha-nova-de-teste' };
  await call('POST', ask, 400, {});
  await call('POST', ask, 202, { email: 'ninguem@exemplo.test' });
  await call('POST', confirm, 410, change);
  await call('POST', ask, 202, { email: 'aluno@exemplo.test' });
  await call('POST', confirm, 400, {});
  await call('POST', confirm, 422, { ...change, newPassword: 'curta' });
  await call('POST', confirm, 204, change);
  await call('POST', confirm, 410, change);
  await call('POST', '/v1/auth/login', 401, { email: 'aluno@exemplo.test', password: 'senha-de-teste-10', client: 'mobile' });
  await call('POST', '/v1/auth/login', 200, { email: 'aluno@exemplo.test', password: change.newPassword, client: 'mobile' });
});

test('autorizações, ficha, marcas e lesões respondem no formato exato do contrato', async ({ request }) => {
  await request.post(`${API}/__reset`);
  let token = '';
  const call = caller(request, () => token);
  const consents = '/v1/athletes/me/consents';
  await call('GET', consents, 401);
  ({ token } = await call('POST', '/v1/auth/login', 200, { email: 'aluno@exemplo.test', password: 'senha-de-teste-10', client: 'mobile' }));

  expect((await call('GET', '/v1/consents/texts', 200)).texts).toHaveLength(6);
  expect(await call('GET', '/v1/features', 200)).toEqual({ realPhotoAi: false, bodyFatEstimate: false });
  const states = (await call('GET', consents, 200)).consents as { kind: string; state: string }[];
  expect(states.map(({ kind }) => kind)).toEqual(['health', 'health_diary', 'meal_ai', 'album', 'album_coach', 'bodyfat']);
  expect(states.every(({ state }) => state === 'never')).toBe(true);

  // Lesão sem a autorização: a leitura vem vazia, e a escrita é recusada.
  const injuries = '/v1/athletes/me/injuries';
  const list = '/v1/athletes/{athleteId}/injuries';
  const one = `${list}/{injuryId}`;
  const injury = { region: 'shoulder', startedOn: '2026-12-01', note: 'Nota de teste' };
  expect(await call('GET', injuries, 200, undefined, list)).toEqual({ injuries: [], hiddenByConsent: true });
  expect((await call('POST', injuries, 403, injury, list)).error.code).toBe('CONSENT_REQUIRED');

  const health = { kind: 'health', textVersion: 1, decision: 'granted' };
  await call('POST', consents, 400, { kind: 'health' });
  expect((await call('POST', consents, 409, { ...health, textVersion: 2 })).error.code).toBe('CONSENT_TEXT_STALE');
  expect((await call('POST', consents, 422, { ...health, decision: 'revoked' })).error.code).toBe('CONSENT_TRANSITION_INVALID');
  expect((await call('POST', consents, 422, { ...health, eraseData: true })).error.code).toBe('VALIDATION_FAILED');
  expect((await call('POST', consents, 403, { ...health, kind: 'bodyfat' })).error.code).toBe('FEATURE_DISABLED');
  expect((await call('POST', consents, 200, health)).state).toBe('granted');

  const created = await call('POST', injuries, 201, injury, list);
  await call('POST', injuries, 409, injury, list);
  await call('POST', injuries, 400, { startedOn: '2026-12-01' }, list);
  await call('POST', injuries, 422, { ...injury, region: 'knee', startedOn: '2099-01-01' }, list);
  expect(await call('GET', injuries, 200, undefined, list)).toEqual({ injuries: [created], hiddenByConsent: false });
  const path = `${injuries}/${created.id}`;
  await call('PATCH', path, 400, {}, one);
  await call('PATCH', `${injuries}/00000000-0000-7000-8000-0000000000ff`, 404, { status: 'closed' }, one);
  expect((await call('PATCH', path, 200, { status: 'closed' }, one)).status).toBe('closed');
  await call('PATCH', path, 422, { status: 'closed' }, one);

  // Texto novo: a concessão antiga deixa de valer até o novo aceite. Depois, revogar com apagamento leva as lesões.
  await request.post(`${API}/__new-health-text`);
  expect((await call('GET', consents, 200)).consents[0]).toMatchObject({ state: 'granted', stale: true, currentTextVersion: 2 });
  await call('PATCH', path, 403, { status: 'closed' }, one);
  await call('POST', consents, 200, { ...health, textVersion: 2 });
  expect((await call('GET', injuries, 200, undefined, list)).injuries).toHaveLength(1);
  await call('POST', consents, 200, { kind: 'health', textVersion: 2, decision: 'revoked', eraseData: true });
  await call('POST', consents, 200, { ...health, textVersion: 2 });
  expect((await call('GET', injuries, 200, undefined, list)).injuries).toEqual([]);

  const profile = '/v1/athletes/{athleteId}/profile';
  expect((await call('GET', '/v1/athletes/me/profile', 200, undefined, profile)).showOnBoard).toBe(false);
  await call('PUT', '/v1/athletes/me/preferences', 400, { showOnBoard: 'sim' });
  await call('PUT', '/v1/athletes/me/preferences', 204, { showOnBoard: true });
  expect((await call('GET', '/v1/athletes/me/profile', 200, undefined, profile)).showOnBoard).toBe(true);

  await call('GET', '/v1/catalog/meta', 200);
  const exercises = '/v1/catalog/exercises';
  const found = (await call('GET', `${exercises}?kind=strength&limit=20`, 200, undefined, exercises)).items as { id: string; namePt: string }[];
  expect(found.map(({ namePt }) => namePt)).toEqual(['Agachamento', 'Supino']);

  const marks = '/v1/athletes/me/marks';
  const all = '/v1/athletes/{athleteId}/marks';
  const put = `${all}/{exerciseId}`;
  const mark = { oneRmKg: 100, measuredOn: '2026-12-01', source: 'tested' };
  const url = `${marks}/${found[0]!.id}`;
  for (const oneRmKg of [0, 1000, 80.555]) await call('PUT', url, 400, { ...mark, oneRmKg }, put);
  await call('PUT', url, 422, { ...mark, measuredOn: '2099-01-01' }, put);
  for (const [id, reason] of [['0203', 'not_strength'], ['0204', 'archived'], ['02ff', 'not_found']]) {
    expect((await call('PUT', `${marks}/00000000-0000-7000-8000-00000000${id}`, 422, mark, put)).error.details).toEqual([{ reason }]);
  }
  expect((await call('PUT', url, 409, { ...mark, oneRmKg: 300.01 }, put)).error.details).toEqual([{ oneRmKg: 300.01, previousKg: null }]);
  await call('PUT', url, 200, mark, put);
  await call('PUT', url, 200, { ...mark, oneRmKg: 130, measuredOn: '2026-12-02' }, put);
  await call('PUT', url, 409, { ...mark, oneRmKg: 169.01, measuredOn: '2026-12-03' }, put);
  await call('PUT', url, 200, { ...mark, oneRmKg: 169.01, measuredOn: '2026-12-03', confirmUnusual: true }, put);
  expect((await call('GET', marks, 200, undefined, all)).marks).toMatchObject([{ exerciseNamePt: 'Agachamento', oneRmKg: 169.01, measuredOn: '2026-12-03' }]);
});

test('a semana do aluno responde no formato exato do contrato', async ({ request }) => {
  await request.post(`${API}/__reset`);
  let token = '';
  const call = caller(request, () => token);
  const path = '/v1/athletes/me/weeks/current';
  const email = 'aluno@exemplo.test';
  await call('GET', path, 401);
  ({ token } = await call('POST', '/v1/auth/login', 200, { email: 'treinador@exemplo.test', password: 'senha-de-teste-10', client: 'mobile' }));
  await call('GET', path, 403);
  ({ token } = await call('POST', '/v1/auth/login', 200, { email, password: 'senha-de-teste-10', client: 'mobile' }));
  expect(await call('GET', path, 200)).toMatchObject({ current: null, next: null, republished: false, todayDayIndex: null });
  for (const scenario of ['published', 'next-day', 'republished', 'rest', 'over', 'next-only', 'return']) {
    expect((await request.post(`${API}/__week`, { data: { email, scenario } })).status(), scenario).toBe(204);
    const { current, next, today, todayDayIndex } = await call('GET', path, 200);
    // O servidor de mentira segue as regras do contrato: data do dia, dia de hoje e versão.
    for (const week of [current, next].filter(Boolean)) {
      for (const { dayIndex, date } of week.days) expect(Date.parse(date) - Date.parse(week.startDate)).toBe((dayIndex - 1) * 86_400_000);
    }
    const index = current ? (Date.parse(today) - Date.parse(current.startDate)) / 86_400_000 + 1 : null;
    expect(todayDayIndex, scenario).toBe(index !== null && index <= 7 ? index : null);
  }
  expect((await request.post(`${API}/__week`, { data: { email, scenario: 'outro' } })).status()).toBe(400);
});

test('o WOD do aluno (rota 83, quadro, rota 81 com meta=1 e seção wods do pacote) responde no formato exato do contrato', async ({ request }) => {
  await request.post(`${API}/__reset`);
  let token = '';
  const call = caller(request, () => token);
  const list = '/v1/athletes/me/wods';
  const fran = '00000000-0000-7000-8000-0000000c0001';
  const amrap = '00000000-0000-7000-8000-0000000c0002';
  await call('GET', list, 401);
  ({ token } = await call('POST', '/v1/auth/login', 200, { email: 'treinador@exemplo.test', password: 'senha-de-teste-10', client: 'mobile' }));
  await call('GET', list, 403);
  ({ token } = await call('POST', '/v1/auth/login', 200, { email: 'aluno@exemplo.test', password: 'senha-de-teste-10', client: 'mobile' }));
  const { items } = await call('GET', list, 200);
  expect(items.map(({ id }: { id: string }) => id)).toEqual([fran, amrap]);
  for (const { id } of items) {
    await call('GET', `/v1/wods/${id}/board`, 200, undefined, '/v1/wods/{wodId}/board');
    await call('GET', `/v1/wods/${id}/pdf?meta=1`, 200, undefined, '/v1/wods/{wodId}/pdf');
  }
  const notReady = await request.get(`${API}/v1/wods/${amrap}/pdf`, { headers: { authorization: `Bearer ${token}` } });
  expect(notReady.status()).toBe(409);
  expect((await notReady.json()).error.code).toBe('PDF_NOT_READY');
  await call('GET', '/v1/wods/00000000-0000-7000-8000-0000000c0fff/board', 404, undefined, '/v1/wods/{wodId}/board');
  const file = await request.get(`${API}/v1/wods/${fran}/pdf`, { headers: { authorization: `Bearer ${token}` } });
  expect(file.headers()['content-type']).toBe('application/pdf');
  expect(file.headers()['content-disposition']).toMatch(/^attachment; filename="[A-Za-z0-9_]{1,80}\.pdf"$/);
  // A seção `wods` do pacote tem a forma de cada item da rota 83 (x-sections do contrato).
  const pack = await (await request.get(`${API}/v1/athletes/me/offline-pack`, { headers: { authorization: `Bearer ${token}` } })).json();
  expect(pack.wods).toHaveLength(2);
  for (const wod of pack.wods) expect(differences({ $ref: '#/components/schemas/AthleteWodDto' }, wod)).toEqual([]);
});

test('a análise de refeição (rotas 84, 86 e 87) responde no formato exato do contrato', async ({ request }) => {
  await request.post(`${API}/__reset`);
  let token = '';
  const call = caller(request, () => token);
  ({ token } = await call('POST', '/v1/auth/login', 200, { email: 'aluno@exemplo.test', password: 'senha-de-teste-10', client: 'mobile' }));
  const authorization = `Bearer ${token}`;
  const setMeals = async (data: object) => expect((await request.post(`${API}/__meals`, { data })).status()).toBe(204);
  const mealId = '00000000-0000-7000-8000-000000024001';
  const template = '/v1/athletes/me/meals/{mealId}/analysis';
  const path = `/v1/athletes/me/meals/${mealId}/analysis`;
  const read = () => call('GET', `/v1/athletes/me/meals?mealId=${mealId}`, 200, undefined, '/v1/athletes/{athleteId}/meals');
  // Rota 86 com a chave de idempotência (o `call` não manda cabeçalho próprio).
  const ask = async (status: number, key: string | null = randomUUID()) => {
    const response = await request.post(API + path, { data: {}, headers: { authorization, ...(key ? { 'idempotency-key': key } : {}) } });
    expect(response.status(), `POST ${path}`).toBe(status);
    const body = await response.json();
    expect(differences(contract.paths[template]!.post!.responses[status]!.content!['application/json']!.schema, body)).toEqual([]);
    return body;
  };
  const sync = async (rev: number, photoId: string | null) => {
    const data = { eatenAt: '2026-12-17T15:00:00.000Z', kind: 'lunch', description: 'Refeição de teste', kcal: null, proteinG: null, carbsG: null, fatG: null, photoId };
    const answer = await call('POST', '/v1/sync/batch', 200, { deviceId: randomUUID(), ops: [{ seq: rev, entity: 'meal', id: mealId, rev, deleted: false, data }] });
    expect(answer.results[0].result).toBe('applied');
  };

  await ask(422, null);
  expect((await ask(403)).error.code).toBe('FEATURE_DISABLED');
  await setMeals({ realPhotoAi: true });
  expect(await call('GET', '/v1/features', 200)).toEqual({ realPhotoAi: true, bodyFatEstimate: false });
  expect((await ask(403)).error.details).toEqual([{ kinds: ['meal_ai'] }]);
  await setMeals({ mealAi: 'granted' });
  expect((await ask(403)).error.details).toEqual([{ kinds: ['health_diary'] }]);
  await setMeals({ diary: 'granted' });
  expect((await ask(404)).error.code).toBe('NOT_FOUND');
  await sync(1, null);
  expect((await ask(422)).error.code).toBe('VALIDATION_FAILED');
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const photo = await request.post(`${API}/v1/athletes/me/photos`, {
    headers: { authorization }, multipart: { file: { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: jpeg }, purpose: 'meal' },
  });
  expect(photo.status()).toBe(201);
  await sync(2, (await photo.json()).id);

  const key = randomUUID();
  const created = await ask(202, key);
  expect(await ask(202, key)).toEqual(created);
  expect((await ask(409)).error.code).toBe('CONFLICT');
  const confirm = `${path}/confirm`;
  const values = { kcal: 480, proteinG: 40.5, carbsG: 52, fatG: 9 };
  // Sem análise ready, a rota 87 recusa. A análise pendente termina depois da leitura seguinte da rota 84.
  expect((await call('POST', confirm, 409, values, `${template}/confirm`)).error.code).toBe('CONFLICT');
  expect((await read()).items[0].analysis).toMatchObject({ id: created.analysisId, status: 'pending', kcalEst: null });
  expect((await read()).items[0].analysis).toMatchObject({ status: 'ready', kcalEst: 465, marginPct: 25, disclaimerCode: 'ESTIMATE_CHECK_BEFORE_SAVE' });
  expect((await read()).items[0]).toMatchObject({ kcal: null, rev: 2, source: 'manual' }); // a estimativa não muda a refeição
  for (const wrong of [{ ...values, kcal: -1 }, { ...values, kcal: 10_001 }, { ...values, extra: 1 }, { kcal: 1 }]) {
    await call('POST', confirm, 400, wrong, `${template}/confirm`);
  }
  expect(await call('POST', confirm, 200, values, `${template}/confirm`)).toMatchObject({ ...values, rev: 3, source: 'ai', confirmed: true, analysis: { status: 'confirmed' } });

  await setMeals({ outcome: 'AI_TIMEOUT' });
  await ask(202);
  await read();
  expect((await read()).items[0].analysis).toMatchObject({ status: 'failed', failureCode: 'AI_TIMEOUT', foods: null });
  expect((await read()).items[0]).toMatchObject({ kcal: 480, rev: 3 });
});

test('as medidas (rota 92 e a entidade measurement da rota 64) respondem no formato exato do contrato', async ({ request }) => {
  await request.post(`${API}/__reset`);
  let token = '';
  const call = caller(request, () => token);
  ({ token } = await call('POST', '/v1/auth/login', 200, { email: 'aluno@exemplo.test', password: 'senha-de-teste-10', client: 'mobile' }));
  const template = '/v1/athletes/{athleteId}/measurements';
  const list = (query: string, status = 200) => call('GET', `/v1/athletes/me/measurements${query}`, status, undefined, template);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const data = { measuredOn: day, weightKg: 80.04, waistCm: 82.5, hipCm: null, chestCm: null, armCm: null, thighCm: null };
  const op = (seq: number, id: string, rev: number, change: object = {}, deleted = false) => ({ seq, entity: 'measurement', id, rev, deleted, data: { ...data, ...change } });
  const sync = async (...ops: object[]) => (await call('POST', '/v1/sync/batch', 200, { deviceId: randomUUID(), ops })).results;
  const [a, b] = ['00000000-0000-7000-8000-000000025901', '00000000-0000-7000-8000-000000025902'];

  expect((await list('', 403)).error.details).toEqual([{ kinds: ['health_diary'] }]);
  expect((await sync(op(1, a, 1)))[0]).toMatchObject({ result: 'rejected', code: 'CONSENT_REQUIRED', action: 'retry_after_consent' });
  expect((await request.post(`${API}/__meals`, { data: { diary: 'granted' } })).status()).toBe(204);
  const results = await sync(op(1, a, 1), op(2, b, 1, { weightKg: 19.9 }), op(3, b, 1, { extra: 1 }), op(4, b, 1, { measuredOn: '1999-12-31' }));
  expect(results.map((r: { result: string; code?: string }) => r.code ?? r.result)).toEqual(['applied', 'VALIDATION', 'VALIDATION', 'VALIDATION']);
  expect((await sync(op(1, a, 1)))[0].result).toBe('duplicate');
  const page = await list('?limit=100');
  expect(page).toEqual({ items: [expect.objectContaining({ id: a, weightKg: 80, waistCm: 82.5, rev: 1 })], nextCursor: null });
  await list('?limit=101', 400);
  await list(`?from=${day}&to=2000-01-01`, 422);
  expect((await sync(op(1, a, 2, {}, true)))[0].result).toBe('applied');
  expect((await list('')).items).toEqual([]);
});

test('a privacidade (rotas 8 e 97 a 103) responde no formato exato do contrato', async ({ request }) => {
  await request.post(`${API}/__reset`);
  let token = '';
  const call = caller(request, () => token);
  const email = 'aluno@exemplo.test';
  const password = 'senha-de-teste-10';
  ({ token } = await call('POST', '/v1/auth/login', 200, { email, password, client: 'mobile' }));
  // Rotas 97 e 101 com a chave de idempotência (o `call` não manda cabeçalho próprio).
  const keyed = async (path: string, status: number, data: object, key: string | null = randomUUID()) => {
    const response = await request.post(API + path, { data, headers: { authorization: `Bearer ${token}`, ...(key ? { 'idempotency-key': key } : {}) } });
    expect(response.status(), `POST ${path}`).toBe(status);
    const body = await response.json();
    expect(differences(contract.paths[path]!.post!.responses[status]!.content!['application/json']!.schema, body), `POST ${path} ${status}`).toEqual([]);
    return body;
  };
  const link = '/v1/me/exports/{exportId}/link';
  const download = '/v1/me/exports/{exportId}/download';

  token = '';
  const notice = await call('GET', '/v1/privacy/notice', 200);
  expect(notice.consents.map(({ kind }: { kind: string }) => kind)).toEqual(['health', 'health_diary', 'meal_ai', 'album', 'album_coach', 'bodyfat']);
  await call('GET', '/v1/me/exports', 401);
  ({ token } = await call('POST', '/v1/auth/login', 200, { email, password, client: 'mobile' }));

  expect(await call('GET', '/v1/me/exports', 200)).toEqual({ items: [] });
  await keyed('/v1/me/exports', 400, {}, null);
  const first = await keyed('/v1/me/exports', 202, {});
  await keyed('/v1/me/exports', 409, {});
  const queued = await call('GET', '/v1/me/exports', 200);
  expect(queued.items).toEqual([expect.objectContaining({ id: first.exportId, status: 'queued', expiresAt: null, failureCode: null })]);
  const linkOf = `/v1/me/exports/${first.exportId}/link`;
  await call('POST', linkOf, 400, {}, link);
  expect((await call('POST', linkOf, 409, { password }, link)).error.code).toBe('CONFLICT');
  expect((await request.post(`${API}/__privacy`, { data: { email, ready: true } })).status()).toBe(204);
  expect((await call('POST', linkOf, 422, { password: 'errada' }, link)).error.code).toBe('PASSWORD_INVALID');
  await call('POST', `/v1/me/exports/${randomUUID()}/link`, 404, { password }, link);
  const signed = await call('POST', linkOf, 200, { password }, link);
  token = '';
  const file = await request.get(API + signed.url);
  expect(file.status()).toBe(200);
  expect(file.headers()['content-type']).toBe('application/zip');
  await call('GET', signed.url.replace(/sig=[0-9a-f]{64}/, `sig=${'0'.repeat(64)}`), 404, undefined, download);
  ({ token } = await call('POST', '/v1/auth/login', 200, { email, password, client: 'mobile' }));
  // A 5ª senha errada em 15 minutos responde 429, e a certa também, dentro da janela.
  for (let i = 2; i <= 4; i++) await call('POST', linkOf, 422, { password: 'errada' }, link);
  await call('POST', linkOf, 429, { password: 'errada' }, link);
  await call('POST', linkOf, 429, { password }, link);
  await request.post(`${API}/__reset`);
  ({ token } = await call('POST', '/v1/auth/login', 200, { email, password, client: 'mobile' }));

  expect(await call('GET', '/v1/me/access-history', 200)).toEqual({ items: [], nextCursor: null });
  expect((await request.post(`${API}/__privacy`, { data: { email, access: 3 } })).status()).toBe(204);
  const page = await call('GET', '/v1/me/access-history?limit=2', 200, undefined, '/v1/me/access-history');
  expect(page.items).toHaveLength(2);
  expect((await call('GET', `/v1/me/access-history?limit=2&cursor=${page.nextCursor}`, 200, undefined, '/v1/me/access-history')).nextCursor).toBeNull();
  await call('GET', '/v1/me/access-history?limit=101', 400, undefined, '/v1/me/access-history');

  expect((await call('PATCH', '/v1/me', 200, { name: 'Aluno Exemplo Silva' })).user.name).toBe('Aluno Exemplo Silva');
  await call('PATCH', '/v1/me', 400, {});
  expect((await call('PATCH', '/v1/me', 422, { email: 'outro@exemplo.test' })).error.code).toBe('PASSWORD_INVALID');
  expect((await call('PATCH', '/v1/me', 409, { email: 'novo@exemplo.test', currentPassword: password })).error.code).toBe('EMAIL_IN_USE');
  expect((await call('PATCH', '/v1/me', 422, { birthDate: `${new Date().getFullYear() - 17}-01-01`, currentPassword: password })).error.code).toBe('AGE_UNDER_18');

  await keyed('/v1/me/deletion', 400, { password }, null);
  expect((await keyed('/v1/me/deletion', 422, { password: 'errada' })).error.code).toBe('PASSWORD_INVALID');
  await keyed('/v1/me/deletion', 202, { password });
  expect((await call('GET', '/v1/me', 401)).error.code).toBe('AUTH_SESSION_REVOKED');
  await call('POST', '/v1/auth/login', 401, { email, password, client: 'mobile' });
});

test('o álbum (rota 88 com purpose=album, rotas 93 a 96) responde no formato exato do contrato', async ({ request }) => {
  await request.post(`${API}/__reset`);
  let token = '';
  const call = caller(request, () => token);
  ({ token } = await call('POST', '/v1/auth/login', 200, { email: 'aluno@exemplo.test', password: 'senha-de-teste-10', client: 'mobile' }));
  const authorization = `Bearer ${token}`;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const upload = async (status: number, fields: Record<string, string>) => {
    const response = await request.post(`${API}/v1/athletes/me/photos`, {
      headers: { authorization }, multipart: { file: { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) }, ...fields },
    });
    expect(response.status(), `POST /v1/athletes/me/photos ${status}`).toBe(status);
    const body = await response.json();
    expect(differences(contract.paths['/v1/athletes/me/photos']!.post!.responses[status]!.content!['application/json']!.schema, body)).toEqual([]);
    return body;
  };
  const list = (status: number, athleteId = 'me', query = '') => call('GET', `/v1/athletes/${athleteId}/album${query}`, status, undefined, '/v1/athletes/{athleteId}/album');
  const compare = (status: number, a: string, b: string) => call('GET', `/v1/athletes/me/album/compare?a=${a}&b=${b}`, status, undefined, '/v1/athletes/me/album/compare');
  const remove = (status: number, ids?: string) => call('DELETE', `/v1/athletes/me/album${ids ? `?ids=${ids}` : ''}`, status, undefined, '/v1/athletes/me/album');

  expect((await upload(403, { purpose: 'album', angle: 'front', takenOn: day })).error.details).toEqual([{ kinds: ['album'] }]);
  expect((await list(403)).error.details).toEqual([{ kinds: ['album'] }]);
  expect((await request.post(`${API}/__meals`, { data: { album: 'granted' } })).status()).toBe(204);
  await upload(422, { purpose: 'album', angle: 'top', takenOn: day });
  await upload(422, { purpose: 'album', angle: 'front', takenOn: '1999-12-31' });
  const front = await upload(201, { purpose: 'album', angle: 'front', takenOn: day });
  expect(front).toMatchObject({ purpose: 'album', angle: 'front', takenOn: day });
  const side = await upload(201, { purpose: 'album', angle: 'side', takenOn: day });
  const old = await upload(201, { purpose: 'album', angle: 'front', takenOn: '2026-01-02' });
  expect((await list(200, 'me', '?limit=100')).items.map(({ photoId }: { photoId: string }) => photoId)).toEqual([side.id, front.id, old.id]);
  await list(400, 'me', '?limit=101');
  await list(404, '00000000-0000-7000-8000-000000026999');
  await call('GET', `/v1/photos/${front.id}/link`, 200, undefined, '/v1/photos/{photoId}/link');

  const pair = await compare(200, front.id, old.id);
  expect([pair.a.photoId, pair.b.photoId, pair.a.measurements]).toEqual([front.id, old.id, null]);
  expect((await compare(422, front.id, side.id)).error.code).toBe('COMPARE_INVALID');
  expect((await compare(422, front.id, front.id)).error.code).toBe('COMPARE_INVALID');
  await compare(404, front.id, '00000000-0000-7000-8000-000000026999');
  expect((await call('POST', '/v1/athletes/me/body-fat', 403, {})).error.code).toBe('FEATURE_DISABLED');

  expect(await remove(202, side.id)).toEqual({ deleted: 1 });
  await remove(404, '00000000-0000-7000-8000-000000026999');
  await remove(400, 'nao-e-id');
  expect((await request.post(`${API}/__meals`, { data: { album: 'revoked' } })).status()).toBe(204);
  expect(await remove(202)).toEqual({ deleted: 2 }); // apagar não depende da autorização (L-22)
  expect((await request.post(`${API}/__meals`, { data: { album: 'granted' } })).status()).toBe(204);
  expect(await list(200)).toEqual({ items: [], nextCursor: null });
});

test('a conferência acusa campo a menos, campo a mais, tipo e formato errados', () => {
  const schema = { $ref: '#/components/schemas/SessionItem' };
  const good = { id: '00000000-0000-7000-8000-000000000001', client: 'web', deviceLabel: null, lastUsedAt: '2026-12-17T12:00:00.000Z', current: true };
  expect(differences(schema, good)).toEqual([]);
  const { current: _, ...missing } = good;
  for (const bad of [missing, { ...good, extra: 1 }, { ...good, id: '1' }, { ...good, client: 'tv' }, { ...good, current: 'sim' }, { ...good, lastUsedAt: 'ontem' }]) {
    expect(differences(schema, bad)).toHaveLength(1);
  }
  const nullable = { anyOf: [schema, { type: 'null' }] };
  expect(differences(nullable, good)).toEqual([]);
  expect(differences(nullable, null)).toEqual([]);
  expect(differences(nullable, { ...good, id: '1' })).toHaveLength(1);
});

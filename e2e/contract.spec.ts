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
}
interface Contract {
  paths: Record<string, Record<string, { responses: Record<string, { content?: Record<string, { schema: Schema }> }> }>>;
  components: { schemas: Record<string, Schema> };
}

const API = 'http://127.0.0.1:4316';
const contract = JSON.parse(readFileSync('contract/openapi.json', 'utf8')) as Contract;
const FORMATS: Record<string, RegExp> = {
  uuid: /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,
  'date-time': /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/,
};

const typeOf = (value: unknown) =>
  value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value;

/** Lista as diferenças entre o valor e o esquema. Campo fora do contrato também é diferença. */
function differences(schema: Schema, value: unknown, at = '$'): string[] {
  if (schema.$ref) return differences(contract.components.schemas[schema.$ref.split('/').pop()!]!, value, at);
  if ('const' in schema && schema.const !== value) return [`${at}: ${JSON.stringify(value)}`];
  if (schema.enum && !schema.enum.includes(value)) return [`${at}: ${JSON.stringify(value)} fora da lista`];
  if (schema.type && ![schema.type].flat().includes(typeOf(value))) return [`${at}: tipo ${typeOf(value)}`];
  if (schema.format && typeof value === 'string' && !FORMATS[schema.format]?.test(value)) return [`${at}: formato ${schema.format}`];
  if (Array.isArray(value)) return value.flatMap((item, i) => differences(schema.items ?? {}, item, `${at}[${i}]`));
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

test('a conferência acusa campo a menos, campo a mais, tipo e formato errados', () => {
  const schema = { $ref: '#/components/schemas/SessionItem' };
  const good = { id: '00000000-0000-7000-8000-000000000001', client: 'web', deviceLabel: null, lastUsedAt: '2026-12-17T12:00:00.000Z', current: true };
  expect(differences(schema, good)).toEqual([]);
  const { current: _, ...missing } = good;
  for (const bad of [missing, { ...good, extra: 1 }, { ...good, id: '1' }, { ...good, client: 'tv' }, { ...good, current: 'sim' }, { ...good, lastUsedAt: 'ontem' }]) {
    expect(differences(schema, bad)).toHaveLength(1);
  }
});

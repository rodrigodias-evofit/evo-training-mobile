// API de mentira para o teste de ponta a ponta. CORS aberto: use só em teste.
// `e2e/contract.spec.ts` confere cada resposta com `contract/openapi.json`.
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const PORT = 4316;
const PASSWORD = 'senha-de-teste-10';
const TENANT = '00000000-0000-7000-8000-000000000100';
const PUBLISHED = '2026-12-17T12:00:00.000Z';
const TEAM = { name: 'Equipe Exemplo', accentHex: null };
const TERMS = [
  { docKind: 'terms', version: 1, bodyPt: 'Termos de uso de teste, versão 1.', publishedAt: PUBLISHED },
  { docKind: 'privacy', version: 1, bodyPt: 'Aviso de privacidade de teste, versão 1.', publishedAt: PUBLISHED },
];

const person = (n, name, email, role, accepted) => ({
  user: { id: `00000000-0000-7000-8000-00000000000${n}`, name, email, roles: { admin: false, coach: false, athlete: false, [role]: true } },
  accepted: new Map(accepted ? TERMS.map(({ docKind }) => [docKind, PUBLISHED]) : []),
});

let people;
let sessions; // { id, token, email, client, deviceLabel, lastUsedAt, revoked }
function reset() {
  people = new Map([
    person(1, 'Aluno Exemplo', 'aluno@exemplo.test', 'athlete', true),
    person(2, 'Aluno Novo', 'novo@exemplo.test', 'athlete', false),
    person(3, 'Treinador Exemplo', 'treinador@exemplo.test', 'coach', true),
  ].map((p) => [p.user.email, p]));
  sessions = [];
}
reset();

async function readJson(req) {
  let text = '';
  for await (const chunk of req) text += chunk;
  try {
    const body = JSON.parse(text);
    return body && typeof body === 'object' ? body : null;
  } catch {
    return null;
  }
}

createServer(async (req, res) => {
  const send = (status, body, headers = {}) => {
    res.writeHead(status, {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, content-type, x-evo-client',
      'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
      ...headers,
    });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const fail = (status, code, message, retryAfterSec = null) =>
    send(status, { error: { code, message, details: [], requestId: randomUUID(), retryAfterSec } }, retryAfterSec === null ? {} : { 'retry-after': String(retryAfterSec) });

  const route = `${req.method} ${req.url}`;
  if (req.method === 'OPTIONS') return send(204);
  if (route === 'GET /healthz') return send(200, { ok: true });
  if (route === 'POST /__reset') {
    reset();
    return send(204);
  }

  if (route === 'POST /v1/auth/login') {
    const body = await readJson(req);
    if (!body || !body.email || !body.password || !['web', 'mobile'].includes(body.client)) return fail(400, 'VALIDATION_FAILED', 'Conteúdo inválido.');
    if (body.email === 'travado@exemplo.test') return fail(401, 'AUTH_INVALID_CREDENTIALS', 'E-mail ou senha incorretos.', 900);
    const found = people.get(body.email);
    if (!found || body.password !== PASSWORD) return fail(401, 'AUTH_INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');
    const token = `${TENANT}.${randomBytes(32).toString('base64url')}`;
    sessions.push({ id: randomUUID(), token, email: body.email, client: body.client, deviceLabel: body.deviceLabel ?? null, lastUsedAt: new Date().toISOString(), revoked: false });
    return send(200, { token, user: found.user, team: TEAM });
  }

  if (!req.url.startsWith('/v1/')) return fail(404, 'NOT_FOUND', 'Rota não encontrada.');
  const session = sessions.find(({ token }) => req.headers.authorization === `Bearer ${token}`);
  if (!session) return fail(401, 'AUTH_REQUIRED', 'Entre de novo.');
  if (session.revoked) return fail(401, 'AUTH_SESSION_REVOKED', 'Sua sessão terminou.');
  session.lastUsedAt = new Date().toISOString();
  const { user, accepted } = people.get(session.email);
  const own = () => sessions.filter(({ email, revoked }) => email === session.email && !revoked);

  if (route === 'POST /v1/auth/logout') {
    session.revoked = true;
    return send(204);
  }
  if (route === 'GET /v1/me') {
    const termsPending = TERMS.filter(({ docKind }) => !accepted.has(docKind)).map(({ docKind, version }) => ({ docKind, version }));
    return send(200, { user, roles: user.roles, team: TEAM, termsPending });
  }
  if (route === 'GET /v1/me/sessions') {
    return send(200, own().map(({ id, client, deviceLabel, lastUsedAt }) => ({ id, client, deviceLabel, lastUsedAt, current: id === session.id })));
  }
  if (route === 'DELETE /v1/me/sessions') {
    for (const other of own()) other.revoked = other !== session;
    return send(204);
  }
  if (req.method === 'DELETE' && req.url.startsWith('/v1/me/sessions/')) {
    const target = own().find(({ id }) => req.url === `/v1/me/sessions/${id}`);
    if (!target) return fail(404, 'NOT_FOUND', 'Sessão não encontrada.');
    target.revoked = true;
    return send(204);
  }
  if (route === 'GET /v1/me/terms') {
    return send(200, { documents: TERMS.map((term) => ({ ...term, accepted: accepted.has(term.docKind), acceptedAt: accepted.get(term.docKind) ?? null })) });
  }
  if (route === 'POST /v1/me/terms-acceptances') {
    const body = await readJson(req);
    if (!body) return fail(400, 'VALIDATION_FAILED', 'Conteúdo inválido.');
    if (!TERMS.some(({ docKind, version }) => docKind === body.docKind && version === body.version)) return fail(422, 'VALIDATION_FAILED', 'Esta versão não é a vigente.');
    if (!accepted.has(body.docKind)) accepted.set(body.docKind, new Date().toISOString());
    return send(204);
  }
  return fail(404, 'NOT_FOUND', 'Rota não encontrada.');
}).listen(PORT, '127.0.0.1', () => console.log(`mock-api em http://127.0.0.1:${PORT}`));

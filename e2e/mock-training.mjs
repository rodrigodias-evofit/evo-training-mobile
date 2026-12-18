// Treino sem internet para a API de mentira (HIST-ET-019): pacote (rota 63), envio em lotes (rota 64) e controles do teste.
// Só roda em teste. `e2e/mock-api.mjs` chama `handleTraining` antes das próprias rotas.
import { readFileSync } from 'node:fs';

const FIXTURE = readFileSync(new URL('./fixtures/pack.json', import.meta.url), 'utf8');
const ETAG_BASE = 'pack-teste';
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, x-evo-client, if-none-match',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-expose-headers': 'etag',
};
const ROUTES = ['/v1/athletes/me/offline-pack', '/v1/sync/batch'];

/** Hoje em Brasília, em AAAA-MM-DD. */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

/**
 * Registros das outras histórias, como na API: seções do pacote (`{ key, build(email), tag(email) }`) e entidades da rota 64
 * (`apply(op, email)`). Cada rota continua com um só dono: o pacote e o lote são deste arquivo.
 */
const packSections = [];
const entityHandlers = new Map();
export const registerPackSection = (section) => void packSections.push(section);
export const registerEntity = (entity, apply) => void entityHandlers.set(entity, apply);
// HIST-ET-023: outra história pode somar o próprio dado ao pacote e uma entidade à rota 64.
let extension = null;
export const extendTraining = (next) => void (extension = next);

let state;
function reset() {
  state = {
    health: 'granted',
    bodyfat: 'none', // HIST-ET-028: a função segue desligada; o estado só acompanha a decisão da rota 39
    trainingEmails: new Set(), // só estes alunos recebem a semana de treino no pacote
    failNextBatch: false,
    poisonId: null,
    records: new Map(), // id -> { entity, rev, data }
    applied: [], // cada aplicação: { entity, id, rev }
    opsReceived: 0,
    painAlertsReceived: 0,
    batches: 0,
  };
}
reset();

function packNow(email = null) {
  const pack = JSON.parse(FIXTURE.replaceAll('__TODAY__', today()));
  if (email !== null && !state.trainingEmails.has(email)) pack.weeks.current = null; // o pacote segue a semana do próprio aluno
  pack.consents.health = state.health;
  pack.consents.bodyfat = state.bodyfat;
  extension?.pack(pack);
  pack.generatedAt = new Date().toISOString();
  for (const section of packSections) pack[section.key] = section.build(email);
  return pack;
}
// O ETag muda com o dia e com a autorização; `generatedAt` fica fora dele, como no contrato.
const etagNow = (email) =>
  `"${[ETAG_BASE, today(), state.health, state.bodyfat, state.trainingEmails.has(email) ? 'semana' : 'vazio', ...packSections.map((section) => section.tag(email))].join('-')}${extension?.etag() ?? ''}"`;
/**
 * HIST-ET-028: a decisão da rota 39 (`mock-api.mjs`) chega ao pacote. Este arquivo guarda `health` e `bodyfat` do pacote;
 * as outras quatro ficam com `mock-meals.mjs`. Devolve `true` quando o tipo é deste arquivo.
 */
export function setPackConsent(kind, value) {
  if (kind !== 'health' && kind !== 'bodyfat') return false;
  state[kind] = value;
  return true;
}
/** Resposta de `weeks/current` coerente com o pacote: a semana começa hoje e hoje é o dia 1. */
export const trainingWeek = () => ({
  current: packNow().weeks.current, next: null, republished: false, today: today(), timezone: 'America/Sao_Paulo', todayDayIndex: 1,
});

/** Duplicata real: o mesmo registro (mesma série da mesma sessão) aplicado com dois ids, ou o mesmo id e rev aplicado duas vezes. */
function duplicatesApplied() {
  const seen = new Set();
  let duplicates = 0;
  for (const { entity, id, rev } of state.applied) {
    const key = `${entity}:${id}:${rev}`;
    if (seen.has(key)) duplicates += 1;
    seen.add(key);
  }
  const natural = new Map();
  for (const [id, { entity, data }] of state.records) {
    if (entity !== 'set') continue;
    const key = `${data.sessionId}:${data.weekItemId}:${data.setNo}`;
    if (natural.has(key) && natural.get(key) !== id) duplicates += 1;
    natural.set(key, id);
  }
  return duplicates;
}

function apply(op, email) {
  const handler = entityHandlers.get(op.entity);
  if (handler) return handler(op, email);
  const known = state.records.get(op.id);
  const base = { seq: op.seq, entity: op.entity, id: op.id };
  if (known && known.entity !== op.entity) return { ...base, result: 'rejected', action: 'retry_with_new_id', code: 'ID_CONFLICT' };
  const extra = extension?.apply(op, base);
  if (extra) return extra;
  if (op.entity === 'pain_alert' && state.health !== 'granted') {
    return { ...base, result: 'rejected', action: 'retry_after_consent', code: 'CONSENT_REQUIRED' };
  }
  if (op.entity === 'set' || op.entity === 'pain_alert') {
    const parent = state.records.get(op.data?.sessionId);
    if (!parent || parent.entity !== 'session') return { ...base, result: 'rejected', action: 'retry', code: 'PARENT_MISSING' };
  }
  if (known && op.rev === known.rev) return { ...base, result: 'duplicate', action: 'remove', serverRev: known.rev };
  if (known && op.rev < known.rev) return { ...base, result: 'stale', action: 'remove', serverRev: known.rev };
  state.records.set(op.id, { entity: op.entity, rev: op.rev, data: op.data });
  state.applied.push({ entity: op.entity, id: op.id, rev: op.rev });
  return { ...base, result: 'applied', action: 'remove', serverRev: op.rev };
}

/**
 * Atende as rotas do treino. Devolve `true` quando respondeu.
 * `ctx`: `readJson(req)`, `sessionOf(req)` (a sessão aberta, ou nulo) e `setWeek(email, week)`.
 */
export async function handleTraining(req, res, ctx) {
  const path = req.url.split('?')[0];
  const send = (status, body, headers = {}) => {
    res.writeHead(status, { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...CORS, ...headers });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const fail = (status, code) => send(status, { error: { code, message: 'Erro de teste.', details: [], requestId: 'teste', retryAfterSec: null } });

  if (req.method === 'OPTIONS' && ROUTES.includes(path)) {
    send(204);
    return true;
  }
  if (path === '/__reset' && req.method === 'POST') reset(); // o mock principal também limpa o dele e responde
  if (path === '/__state' && req.method === 'GET') {
    const ids = new Set(state.applied.map(({ id }) => id));
    send(200, {
      opsReceived: state.opsReceived, uniqueIds: ids.size, duplicatesApplied: duplicatesApplied(), batches: state.batches,
      painAlertsReceived: state.painAlertsReceived, painAlertsApplied: [...state.records.values()].filter(({ entity }) => entity === 'pain_alert').length,
    });
    return true;
  }
  if (path === '/__control' && req.method === 'POST') {
    const body = (await ctx.readJson(req)) ?? {};
    if (body.failNextBatch === true) state.failNextBatch = true;
    if (typeof body.health === 'string') state.health = body.health;
    if ('poisonId' in body) state.poisonId = body.poisonId;
    if (typeof body.trainingWeekFor === 'string') {
      state.trainingEmails.add(body.trainingWeekFor);
      ctx.setWeek(body.trainingWeekFor, trainingWeek());
    }
    send(204);
    return true;
  }
  if (!ROUTES.includes(path)) return false;

  const session = ctx.sessionOf(req);
  if (!session) {
    fail(401, 'AUTH_REQUIRED');
    return true;
  }
  if (session.revoked) {
    fail(401, 'AUTH_SESSION_REVOKED');
    return true;
  }

  if (path === '/v1/athletes/me/offline-pack' && req.method === 'GET') {
    const etag = etagNow(session.email);
    if (req.headers['if-none-match'] === etag) send(304, undefined, { etag });
    else send(200, packNow(session.email), { etag });
    return true;
  }

  if (path === '/v1/sync/batch' && req.method === 'POST') {
    const body = await ctx.readJson(req);
    const ops = Array.isArray(body?.ops) ? body.ops : null;
    if (!ops) {
      fail(400, 'VALIDATION_FAILED');
      return true;
    }
    if (ops.length === 0) {
      fail(422, 'VALIDATION_FAILED');
      return true;
    }
    if (ops.length > 100) {
      fail(413, 'BATCH_TOO_LARGE');
      return true;
    }
    state.batches += 1;
    state.opsReceived += ops.length;
    state.painAlertsReceived += ops.filter(({ entity }) => entity === 'pain_alert').length;
    if (state.poisonId && ops.some(({ id }) => id === state.poisonId)) {
      fail(500, 'INTERNAL');
      return true;
    }
    const results = ops.toSorted((a, b) => a.seq - b.seq).map((op) => apply(op, session.email));
    if (state.failNextBatch) {
      // Aplica e responde 500: a resposta se perde e o aparelho reenvia o mesmo lote.
      state.failNextBatch = false;
      fail(500, 'INTERNAL');
      return true;
    }
    send(200, { results });
    return true;
  }
  return false;
}

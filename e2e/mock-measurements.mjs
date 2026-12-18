// Medidas para a API de mentira (HIST-ET-025): rota 92 e a entidade `measurement` da rota 64.
// Este arquivo é o único dono da rota 92. A entidade entra pelo registro de `mock-training.mjs` (`registerEntity`, L-124);
// a autorização `health_diary` do pacote continua com `mock-meals.mjs`, e `mock-api.mjs` a passa por `diary()`.
// Só roda em teste. Nenhum valor de medida vai para o console.
import { Buffer } from 'node:buffer';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, x-evo-client',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};
const KEYS = ['measuredOn', 'weightKg', 'waistCm', 'hipCm', 'chestCm', 'armCm', 'thighCm'];
const CM = ['waistCm', 'hipCm', 'chestCm', 'armCm', 'thighCm'];
const DAY = /^\d{4}-\d\d-\d\d$/;

let state;
function reset() {
  state = {
    rows: new Map(), // id -> { email, rev, data, createdAt, receivedAt }
    reads: 0, // leituras da rota 92
  };
}
reset();

/** Amanhã em UTC: o último dia que a API aceita. */
const tomorrowUtc = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
/** Hoje em Brasília (fuso da equipe do pacote), deslocado em dias, em AAAA-MM-DD. */
const dayFrom = (delta) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(Date.now() + delta * 86_400_000));
const realDay = (text) => DAY.test(text) && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text;
const tenth = (n) => Math.round(n * 10) / 10;

/** Confere o `data` como a API: chaves exatas, faixas, data real de 2000-01-01 até amanhã (UTC). */
function valid(data) {
  if (!data || typeof data !== 'object' || Object.keys(data).length !== KEYS.length || !KEYS.every((key) => key in data)) return false;
  if (typeof data.measuredOn !== 'string' || !realDay(data.measuredOn) || data.measuredOn < '2000-01-01' || data.measuredOn > tomorrowUtc()) return false;
  if (typeof data.weightKg !== 'number' || data.weightKg < 20 || data.weightKg > 400) return false;
  return CM.every((key) => data[key] === null || (typeof data[key] === 'number' && data[key] >= 10 && data[key] <= 300));
}

const dtoOf = (id, { rev, data, createdAt }) => ({ id, ...data, rev, createdAt });

/**
 * Tratador da entidade `measurement` (registrado por `mock-api.mjs`). `diary()` devolve o estado de `health_diary`.
 * Gravar sem `granted`: CONSENT_REQUIRED, nada gravado. Apagar não exige autorização e remove a linha (sem lápide).
 */
export const measurementEntity = (diary) => (op, email) => {
  const base = { seq: op.seq, entity: op.entity, id: op.id };
  const known = state.rows.get(op.id);
  if (op.deleted) {
    if (!known || known.email !== email || known.rev >= op.rev) return { ...base, result: 'duplicate', action: 'remove', serverRev: known?.rev ?? op.rev };
    state.rows.delete(op.id);
    return { ...base, result: 'applied', action: 'remove', serverRev: op.rev };
  }
  if (diary() !== 'granted') return { ...base, result: 'rejected', action: 'retry_after_consent', code: 'CONSENT_REQUIRED' };
  if (!valid(op.data)) return { ...base, result: 'rejected', action: 'give_up', code: 'VALIDATION' };
  if (known && known.email !== email) return { ...base, result: 'rejected', action: 'retry_with_new_id', code: 'ID_CONFLICT' };
  if (known && known.rev === op.rev) return { ...base, result: 'duplicate', action: 'remove', serverRev: known.rev };
  if (known && known.rev > op.rev) return { ...base, result: 'stale', action: 'remove', serverRev: known.rev };
  const data = Object.fromEntries(KEYS.map((key) => [key, typeof op.data[key] === 'number' ? tenth(op.data[key]) : op.data[key]]));
  const now = new Date().toISOString();
  state.rows.set(op.id, { email, rev: op.rev, data, createdAt: known?.createdAt ?? now, receivedAt: now });
  return { ...base, result: 'applied', action: 'remove', serverRev: op.rev };
};

/** Ordem da rota 92: measuredOn, depois a hora de recebimento, depois id, tudo decrescente. */
const order = ([idA, a], [idB, b]) =>
  b.data.measuredOn.localeCompare(a.data.measuredOn) || b.receivedAt.localeCompare(a.receivedAt) || idB.localeCompare(idA);

/** A medida mais recente do aluno no dia (ordem da rota 92), para a comparação do álbum (HIST-ET-026, rota 94). Nula sem medida. */
export function measurementOn(email, day) {
  const [found] = [...state.rows.entries()].filter(([, row]) => row.email === email && row.data.measuredOn === day).sort(order);
  return found ? dtoOf(found[0], found[1]) : null;
}

/**
 * Atende a rota 92 e os controles do teste. Devolve `true` quando respondeu.
 * `ctx`: `readJson(req)`, `sessionOf(req)` e `diary()`.
 */
export async function handleMeasurements(req, res, ctx) {
  const url = new URL(req.url, 'http://mock');
  const path = url.pathname;
  const send = (status, body) => {
    res.writeHead(status, { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...CORS });
    res.end(body === undefined ? undefined : JSON.stringify(body));
    return true;
  };
  const fail = (status, code, details = []) => send(status, { error: { code, message: 'Erro de teste.', details, requestId: 'teste', retryAfterSec: null } });

  if (path === '/__reset' && req.method === 'POST') {
    reset();
    return false; // os outros mocks também limpam
  }
  // Controle do teste: grava medidas como se tivessem vindo de outro aparelho. `daysAgo` vira a data.
  if (path === '/__measurements' && req.method === 'POST') {
    const { email, seed } = (await ctx.readJson(req)) ?? {};
    for (const [i, one] of (Array.isArray(seed) ? seed : []).entries()) {
      const at = new Date(Date.now() - (seed.length - i) * 60_000).toISOString();
      const data = { measuredOn: dayFrom(-one.daysAgo), weightKg: one.weightKg, waistCm: null, hipCm: null, chestCm: null, armCm: null, thighCm: null, ...(one.cm ?? {}) };
      state.rows.set(one.id, { email, rev: 1, data, createdAt: at, receivedAt: at });
    }
    return send(204);
  }
  if (path === '/__measurements' && req.method === 'GET') {
    return send(200, { reads: state.reads, items: [...state.rows.entries()].sort(order).map(([id, row]) => dtoOf(id, row)) });
  }
  const match = /^\/v1\/athletes\/([^/]+)\/measurements$/.exec(path);
  if (!match) return false;
  if (req.method === 'OPTIONS') return send(204);
  if (req.method !== 'GET') return fail(404, 'NOT_FOUND');
  const session = ctx.sessionOf(req);
  if (!session) return fail(401, 'AUTH_REQUIRED');
  if (session.revoked) return fail(401, 'AUTH_SESSION_REVOKED');
  if (match[1] !== 'me') return fail(404, 'NOT_FOUND'); // o aplicativo é só do aluno

  const q = url.searchParams;
  const limit = q.has('limit') ? Number(q.get('limit')) : 50;
  const offset = q.has('cursor') ? Number(Buffer.from(q.get('cursor'), 'base64url').toString('utf8')) : 0;
  const from = q.get('from');
  const to = q.get('to');
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0) return fail(400, 'VALIDATION_FAILED');
  if ((from !== null && !realDay(from)) || (to !== null && !realDay(to))) return fail(400, 'VALIDATION_FAILED');
  if (from !== null && to !== null && from > to) return fail(422, 'VALIDATION_FAILED');
  if (ctx.diary() !== 'granted') return fail(403, 'CONSENT_REQUIRED', [{ kinds: ['health_diary'] }]);
  state.reads += 1;
  const all = [...state.rows.entries()]
    .filter(([, row]) => row.email === session.email && (from === null || row.data.measuredOn >= from) && (to === null || row.data.measuredOn <= to))
    .sort(order);
  const page = all.slice(offset, offset + limit).map(([id, row]) => dtoOf(id, row));
  const next = offset + limit < all.length ? Buffer.from(String(offset + limit), 'utf8').toString('base64url') : null;
  return send(200, { items: page, nextCursor: next });
}

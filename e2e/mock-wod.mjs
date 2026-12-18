// WOD do aluno para a API de mentira (HIST-ET-022): rota 83, quadro, rota 81, a seção `wods` do pacote e a entidade `wod_result`.
// Só roda em teste. Este arquivo é o único dono destas rotas; o pacote e o lote continuam de `mock-training.mjs`,
// que chama `wodPackSection` e `applyWodResult` pelos registros dele, como a API faz com os registros de seção e de entidade.
// Faixa de ids própria: `…0000c0xx`.
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, x-evo-client',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-expose-headers': 'content-disposition, etag',
};
const id = (n) => `00000000-0000-7000-8000-0000000c${String(n).padStart(4, '0')}`;
export const WOD_FRAN = id(1);
export const WOD_AMRAP = id(2);
const ATHLETE = '00000000-0000-7000-8000-000000000001'; // Aluno Exemplo, de mock-api.mjs
const STUDENT = 'aluno@exemplo.test';
const OTHER = { athleteId: id(901), name: 'Outra Pessoa Exemplo', showOnBoard: false };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

const movement = (n, name, extra = {}) => ({
  id: id(100 + n), position: n, exerciseId: id(200 + n), exerciseName: name, videoQuery: name, reps: null, durationSec: null, distanceM: null,
  calories: null, rxText: null, scaledExerciseId: null, scaledExerciseName: null, scaledText: null, ...extra,
});
const hoursAgo = (h) => new Date(Date.now() - h * 3_600_000).toISOString();

function wodsNow() {
  return [
    {
      id: WOD_FRAN, title: 'Fran de teste', format: 'ladder_21_15_9', formatParams: { minutes: null, rounds: null, step: null, everyMin: null, times: null },
      timeCapSec: 600, modality: 'solo', pairSplit: null, state: 'published', cohortName: null, notes: null, publishedAt: hoursAgo(1),
      createdAt: hoursAgo(2), updatedAt: hoursAgo(1), footerSplit: null,
      blocks: [{ id: id(10), position: 0, title: null, description: null, movements: [
        movement(1, 'Thruster', { rxText: '43 kg', scaledText: '20 kg' }), movement(2, 'Barra fixa', { scaledExerciseId: id(203), scaledExerciseName: 'Remada no anel' }),
      ] }],
      allowedResultKinds: ['time'], pdf: { status: 'ready' },
    },
    {
      id: WOD_AMRAP, title: 'AMRAP de teste', format: 'amrap', formatParams: { minutes: 12, rounds: null, step: null, everyMin: null, times: null },
      timeCapSec: null, modality: 'solo', pairSplit: null, state: 'published', cohortName: null, notes: null, publishedAt: hoursAgo(48),
      createdAt: hoursAgo(49), updatedAt: hoursAgo(48), footerSplit: null,
      blocks: [{ id: id(11), position: 0, title: null, description: null, movements: [movement(3, 'Burpee', { reps: 10 })] }],
      allowedResultKinds: ['rounds_reps'], pdf: { status: 'pending' },
    },
  ];
}

let state;
function reset() {
  state = {
    results: new Map(), // id -> { athleteId, wodId, rev, deleted, data }
    version: 0, // muda o ETag do pacote quando um resultado muda
    applied: 0,
  };
  // O resultado de outra pessoa, que não ativou a opção do quadro.
  state.results.set(id(900), {
    athleteId: OTHER.athleteId, wodId: WOD_FRAN, rev: 1, deleted: false,
    data: { wodId: WOD_FRAN, scale: 'rx', resultKind: 'time', timeMs: 480_000, rounds: null, extraReps: null, loadKg: null, performedAt: hoursAgo(1) },
  });
}
reset();

const active = (athleteId, wodId) => [...state.results.entries()].find(([, one]) => one.athleteId === athleteId && one.wodId === wodId && !one.deleted);

function myResult(athleteId, wodId) {
  const found = active(athleteId, wodId);
  if (!found) return null;
  const [rid, { rev, data }] = found;
  const { wodId: _wod, ...value } = data;
  return { id: rid, rev, ...value };
}

/** A lista do aluno: a mesma da rota 83 e da seção `wods` do pacote. */
const athleteWods = (athleteId = ATHLETE) => wodsNow().map((wod) => ({ ...wod, myResult: myResult(athleteId, wod.id) }));

/** Seção `wods` do pacote (rota 63). `tag` entra no ETag. */
export const wodPackSection = { key: 'wods', build: (email) => (email === STUDENT ? athleteWods() : []), tag: () => `wods${state.version}` };

const KEYS = ['wodId', 'scale', 'resultKind', 'timeMs', 'rounds', 'extraReps', 'loadKg', 'performedAt'];
function validData(data) {
  if (!data || typeof data !== 'object' || Object.keys(data).some((key) => !KEYS.includes(key))) return false;
  const { scale, resultKind, timeMs, rounds, extraReps, loadKg } = data;
  if (!['rx', 'scaled'].includes(scale)) return false;
  if (resultKind === 'time') return Number.isInteger(timeMs) && timeMs >= 1 && timeMs <= 36_000_000 && rounds === null && extraReps === null && loadKg === null;
  if (resultKind === 'rounds_reps') return Number.isInteger(rounds) && rounds >= 0 && rounds <= 999 && Number.isInteger(extraReps) && extraReps >= 0 && extraReps <= 999 && timeMs === null && loadKg === null;
  if (resultKind === 'load') return typeof loadKg === 'number' && loadKg >= 0 && loadKg <= 999 && timeMs === null && rounds === null && extraReps === null;
  return false;
}

/** Entidade `wod_result` da rota 64, com as regras da história: um resultado ativo por aluno e WOD, edição por `rev`. */
export function applyWodResult(op, athleteId = ATHLETE) {
  const base = { seq: op.seq, entity: op.entity, id: op.id };
  const rejected = (code, action) => ({ ...base, result: 'rejected', code, action });
  const known = state.results.get(op.id);
  if (known && known.athleteId !== athleteId) return rejected('ID_CONFLICT', 'retry_with_new_id');
  if (op.deleted) {
    if (!known || known.rev >= op.rev) return { ...base, result: 'duplicate', action: 'remove', serverRev: known?.rev ?? op.rev };
    Object.assign(known, { rev: op.rev, deleted: true });
    state.version += 1;
    state.applied += 1;
    return { ...base, result: 'applied', action: 'remove', serverRev: op.rev };
  }
  if (!validData(op.data)) return rejected('VALIDATION', 'give_up');
  const wod = wodsNow().find((one) => one.id === op.data.wodId);
  if (!wod) return rejected('PERMISSION', 'give_up');
  if (!wod.allowedResultKinds.includes(op.data.resultKind)) return rejected('VALIDATION', 'give_up');
  if (known && known.wodId !== op.data.wodId) return rejected('ID_CONFLICT', 'retry_with_new_id');
  if (known && known.rev === op.rev) return { ...base, result: 'duplicate', action: 'remove', serverRev: known.rev };
  if (known && known.rev > op.rev) return { ...base, result: 'stale', action: 'remove', serverRev: known.rev };
  const other = active(athleteId, op.data.wodId);
  if (other && other[0] !== op.id) return rejected('DUPLICATE_RESULT', 'give_up');
  state.results.set(op.id, { athleteId, wodId: op.data.wodId, rev: op.rev, deleted: false, data: op.data });
  state.version += 1;
  state.applied += 1;
  return { ...base, result: 'applied', action: 'remove', serverRev: op.rev };
}

function board(wodId, athleteId) {
  const others = new Map([[OTHER.athleteId, OTHER]]);
  const rows = [...state.results.values()].filter((one) => one.wodId === wodId && !one.deleted)
    .filter((one) => one.athleteId === athleteId || others.get(one.athleteId)?.showOnBoard);
  const groups = [];
  for (const scale of ['rx', 'scaled']) {
    for (const resultKind of ['time', 'rounds_reps', 'load']) {
      const entries = rows.filter(({ data }) => data.scale === scale && data.resultKind === resultKind)
        .toSorted((a, b) => (resultKind === 'time' ? a.data.timeMs - b.data.timeMs : resultKind === 'load' ? b.data.loadKg - a.data.loadKg : b.data.rounds - a.data.rounds || b.data.extraReps - a.data.extraReps))
        .map(({ athleteId: who, data }, i) => ({
          // O aluno recebe o próprio id e null nas linhas dos colegas (contrato do quadro).
          position: i + 1, athleteId: who === athleteId ? who : null, athleteName: who === athleteId ? 'Aluno Exemplo' : others.get(who)?.name ?? null, isMe: who === athleteId,
          timeMs: data.timeMs, rounds: data.rounds, extraReps: data.extraReps, loadKg: data.loadKg, performedAt: data.performedAt,
        }));
      if (entries.length > 0) groups.push({ scale, resultKind, entries });
    }
  }
  return { wodId, groups };
}

function pdfMeta(wod) {
  const ready = wod.pdf.status === 'ready';
  return {
    artifactId: id(500), status: wod.pdf.status, fileName: ready ? 'WOD_Fran_de_teste.pdf' : null, pages: ready ? 1 : null, bytes: ready ? PDF.length : null,
    generatedAt: ready ? hoursAgo(1) : null, failureCode: null, problems: [],
  };
}

const ROUTE = /^\/v1\/(athletes\/me\/wods|wods\/([^/]+)\/(board|pdf))$/;

/**
 * Atende as rotas do WOD do aluno e os controles do teste. Devolve `true` quando respondeu.
 * `ctx`: `readJson(req)` e `sessionOf(req)` (a sessão aberta, ou nulo).
 */
export async function handleWod(req, res, ctx) {
  const url = new URL(req.url, 'http://mock');
  const send = (status, body, headers = {}) => {
    res.writeHead(status, { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...CORS, ...headers });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const fail = (status, code) => send(status, { error: { code, message: 'Erro de teste.', details: [], requestId: 'teste', retryAfterSec: null } });

  if (url.pathname === '/__reset' && req.method === 'POST') reset(); // o mock principal também limpa o dele e responde
  // Outro aparelho do mesmo aluno registra um resultado (critério 18b).
  if (url.pathname === '/__wod' && req.method === 'POST') {
    const body = (await ctx.readJson(req)) ?? {};
    const timeMs = Number(body.otherDeviceTimeMs);
    if (!Number.isInteger(timeMs)) {
      fail(400, 'VALIDATION_FAILED');
      return true;
    }
    state.results.set(randomUUID(), {
      athleteId: ATHLETE, wodId: WOD_FRAN, rev: 1, deleted: false,
      data: { wodId: WOD_FRAN, scale: 'rx', resultKind: 'time', timeMs, rounds: null, extraReps: null, loadKg: null, performedAt: hoursAgo(0.5) },
    });
    state.version += 1;
    send(204);
    return true;
  }
  if (url.pathname === '/__wod' && req.method === 'GET') {
    const mine = [...state.results.entries()].filter(([, one]) => one.athleteId === ATHLETE && !one.deleted).map(([rid, one]) => ({ id: rid, rev: one.rev, ...one.data }));
    send(200, { results: mine, applied: state.applied });
    return true;
  }

  const match = ROUTE.exec(url.pathname);
  if (!match) return false;
  if (req.method === 'OPTIONS') {
    send(204);
    return true;
  }
  const session = ctx.sessionOf(req);
  if (!session) {
    fail(401, 'AUTH_REQUIRED');
    return true;
  }
  if (session.revoked) {
    fail(401, 'AUTH_SESSION_REVOKED');
    return true;
  }
  if (req.method !== 'GET') return false;
  // Só o aluno do teste tem WOD; o resto da equipe não entra nestas rotas.
  if (session.email !== STUDENT) {
    fail(match[1] === 'athletes/me/wods' ? 403 : 404, match[1] === 'athletes/me/wods' ? 'FORBIDDEN' : 'NOT_FOUND');
    return true;
  }
  if (match[1] === 'athletes/me/wods') {
    send(200, { items: athleteWods() });
    return true;
  }
  const wod = wodsNow().find((one) => one.id === match[2]);
  if (!wod) {
    fail(404, 'NOT_FOUND');
    return true;
  }
  if (match[3] === 'board') send(200, board(wod.id, ATHLETE));
  else if (url.searchParams.get('meta') === '1') send(200, pdfMeta(wod));
  else if (wod.pdf.status !== 'ready') fail(409, 'PDF_NOT_READY');
  else {
    res.writeHead(200, {
      ...CORS, 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${pdfMeta(wod).fileName}"`, 'cache-control': 'private, no-store',
    });
    res.end(PDF);
  }
  return true;
}

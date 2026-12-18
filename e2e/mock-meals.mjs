// Refeições e fotos para a API de mentira (HIST-ET-023): rotas 84, 88, 89 e 90 e a entidade `meal` da rota 64.
// Álbum (HIST-ET-026): a rota 88 com `purpose=album`, as rotas 89 e 90 da foto de álbum e as autorizações (c) `album` e
// (d) `album_coach` do pacote ficam aqui, porque este arquivo é o dono das fotos. As rotas 93 a 96 são de `mock-album.mjs`.
// Análise por IA (HIST-ET-024): rotas 86 e 87, a chave `realPhotoAi` (lida por `GET /v1/features` em `mock-api.mjs`) e a
// autorização (b) `meal_ai` do pacote. Este arquivo é o único dono das rotas 84, 86, 87, 88, 89 e 90.
// Só roda em teste. Os ids de foto usam a faixa própria `…0000230…` para não colidir com outras histórias.
import { Buffer } from 'node:buffer';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';

const TENANT = '00000000-0000-7000-8000-000000000100';
const SECRET = randomBytes(32);
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, x-evo-client, idempotency-key',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
};

let state;
function reset() {
  state = {
    diary: 'none', // estado de health_diary no pacote: granted, declined, revoked, none ou stale
    album: 'none', // estado de album no pacote (HIST-ET-026), com os mesmos valores
    albumCoach: 'none', // estado de album_coach no pacote
    linksIssued: 0, // links da rota 89 emitidos (a foto do álbum pede um link novo a cada abertura)
    mealAi: 'none', // estado de meal_ai no pacote, com os mesmos valores
    realPhotoAi: false, // chave geral: nasce desligada
    outcome: 'ready', // o que a próxima análise vira na leitura seguinte da rota 84: ready ou um código de falha
    analyses: new Map(), // id da refeição -> última análise (MealAnalysisDto)
    keys: new Map(), // Idempotency-Key -> resposta guardada da rota 86
    failUpload: false,
    photos: new Map(), // id -> { bytes, sig, exp, purpose, email, angle, takenOn, width, height, createdAt }
    meals: new Map(), // id -> { rev, deleted, data, confirmed }
    uploads: [], // o que o servidor recebeu: só medidas e marcas, nunca a imagem
    contentServed: 0,
    nextPhoto: 1,
  };
}
reset();

/** Medidas do JPEG: lê o primeiro quadro SOF. */
function jpegSize(bytes) {
  let i = 2;
  while (i + 9 < bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1];
    const length = bytes.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) };
    i += 2 + length;
  }
  return { width: 0, height: 0 };
}

/** Arquivo `file` de um corpo multipart/form-data, e o campo `purpose`. */
function multipart(body, contentType) {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType ?? '');
  if (!boundary) return null;
  const mark = Buffer.from(`--${boundary[1] ?? boundary[2]}`);
  const out = {};
  let start = body.indexOf(mark);
  while (start !== -1) {
    const next = body.indexOf(mark, start + mark.length);
    if (next === -1) break;
    const part = body.subarray(start + mark.length + 2, next - 2);
    const split = part.indexOf('\r\n\r\n');
    const head = part.subarray(0, split).toString('utf8');
    const name = /name="([^"]+)"/.exec(head)?.[1];
    if (name) out[name] = part.subarray(split + 4);
    start = next;
  }
  return out;
}

const mealDto = (id, { rev, data, confirmed, source = 'manual' }) => ({
  id, eatenAt: data.eatenAt, kind: data.kind, description: data.description, kcal: data.kcal, proteinG: data.proteinG, carbsG: data.carbsG,
  fatG: data.fatG, confirmed, source, photoId: data.photoId, rev, analysis: state.analyses.get(id) ?? null,
});

/**
 * HIST-ET-028: a decisão da rota 39 (`mock-api.mjs`) chega ao pacote. Este arquivo guarda `health_diary`, `meal_ai`, `album`
 * e `album_coach` do pacote. Devolve `true` quando o tipo é deste arquivo.
 */
const PACK_FIELDS = { health_diary: 'diary', meal_ai: 'mealAi', album: 'album', album_coach: 'albumCoach' };
export function setPackConsent(kind, value) {
  const field = PACK_FIELDS[kind];
  if (!field) return false;
  state[field] = value;
  return true;
}

/** Chave geral da análise por foto, para a rota `GET /v1/features` de `mock-api.mjs`. */
export const mealFeatures = () => ({ realPhotoAi: state.realPhotoAi });

// Estimativa fixa, igual à do `FakeAiGateway` da API.
const ESTIMATE = {
  foods: [
    { name: 'Arroz', portion: '4 colheres de sopa', kcal: 200 },
    { name: 'Feijão', portion: '1 concha', kcal: 100 },
    { name: 'Frango grelhado', portion: '1 filé', kcal: 165 },
  ],
  kcalEst: 465, proteinEst: 38, carbsEst: 52, fatEst: 9, marginPct: 25, disclaimerCode: 'ESTIMATE_CHECK_BEFORE_SAVE',
};
const EMPTY_ESTIMATE = { foods: null, kcalEst: null, proteinEst: null, carbsEst: null, fatEst: null, marginPct: null, disclaimerCode: null };

/** A análise pendente termina na leitura seguinte, como se o trabalho da fila tivesse rodado. */
function finishPending() {
  for (const [mealId, analysis] of state.analyses) {
    if (analysis.status !== 'pending') continue;
    state.analyses.set(mealId, state.outcome === 'ready'
      ? { ...analysis, status: 'ready', ...ESTIMATE, failureCode: null }
      : { ...analysis, status: 'failed', ...EMPTY_ESTIMATE, failureCode: state.outcome });
  }
}

/** Liga o pacote e a rota 64 de `mock-training.mjs` às refeições. */
export const mealsExtension = {
  pack(pack) {
    pack.consents.health_diary = state.diary;
    pack.consents.meal_ai = state.mealAi;
    pack.consents.album = state.album;
    pack.consents.album_coach = state.albumCoach;
  },
  etag: () => `-diario-${state.diary}-ia-${state.mealAi}-album-${state.album}-${state.albumCoach}`,
  apply(op, base) {
    if (op.entity !== 'meal') return null;
    if (!op.deleted && state.diary !== 'granted') return { ...base, result: 'rejected', action: 'retry_after_consent', code: 'CONSENT_REQUIRED' };
    const known = state.meals.get(op.id);
    if (known && op.rev === known.rev) return { ...base, result: 'duplicate', action: 'remove', serverRev: known.rev };
    if (known && op.rev < known.rev) return { ...base, result: 'stale', action: 'remove', serverRev: known.rev };
    if (op.deleted) {
      if (known?.data.photoId) state.photos.delete(known.data.photoId);
      state.analyses.delete(op.id);
      state.meals.set(op.id, { rev: op.rev, deleted: true, data: { ...op.data, description: '', kcal: null, proteinG: null, carbsG: null, fatG: null, photoId: null }, confirmed: true });
      return { ...base, result: 'applied', action: 'remove', serverRev: op.rev };
    }
    const photoOk = op.data.photoId === null || state.photos.get(op.data.photoId)?.purpose === 'meal'; // foto de álbum nunca vira foto de refeição
    state.meals.set(op.id, { rev: op.rev, deleted: false, data: { ...op.data, photoId: photoOk ? op.data.photoId : null }, confirmed: true, source: 'manual' });
    return { ...base, result: 'applied', action: 'remove', serverRev: op.rev, ...(photoOk ? {} : { photoDropped: true }) };
  },
};

/**
 * Atende as rotas das refeições. Devolve `true` quando respondeu.
 * `ctx`: `readBody(req)` (Buffer), `readJson(req)` e `sessionOf(req)` (a sessão aberta, com o aluno, ou nulo).
 */
export async function handleMeals(req, res, ctx) {
  const url = new URL(req.url, 'http://mock');
  const path = url.pathname;
  const send = (status, body, headers = {}) => {
    res.writeHead(status, { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...CORS, ...headers });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const fail = (status, code, details = []) => send(status, { error: { code, message: 'Erro de teste.', details, requestId: 'teste', retryAfterSec: null } });
  // As duas abaixo respondem e devolvem `true` (a rota foi atendida).
  const failed = (...args) => (fail(...args), true);
  const sent = (...args) => (send(...args), true);
  const isPhoto = /^\/v1\/photos\/[0-9a-f-]{36}\/(link|content)$/.test(path);
  const analysisPath = /^\/v1\/athletes\/me\/meals\/([^/]+)\/analysis(\/confirm)?$/.exec(path);
  const isOurs = path === '/v1/athletes/me/photos' || path === '/v1/athletes/me/meals' || isPhoto || analysisPath !== null;

  if (path === '/__reset' && req.method === 'POST') {
    reset();
    return false; // os outros mocks também limpam
  }
  if (path === '/__meals' && req.method === 'POST') {
    const body = (await ctx.readJson(req)) ?? {};
    if (typeof body.diary === 'string') state.diary = body.diary;
    if (typeof body.failUpload === 'boolean') state.failUpload = body.failUpload;
    if (typeof body.mealAi === 'string') state.mealAi = body.mealAi;
    if (typeof body.realPhotoAi === 'boolean') state.realPhotoAi = body.realPhotoAi;
    if (typeof body.outcome === 'string') state.outcome = body.outcome;
    if (typeof body.album === 'string') state.album = body.album;
    if (typeof body.albumCoach === 'string') state.albumCoach = body.albumCoach;
    send(204);
    return true;
  }
  if (path === '/__meals' && req.method === 'GET') {
    const live = [...state.meals.entries()].filter(([, meal]) => !meal.deleted).map(([id, meal]) => mealDto(id, meal));
    send(200, { uploads: state.uploads, meals: live, contentServed: state.contentServed, linksIssued: state.linksIssued });
    return true;
  }
  if (!isOurs) return false;
  if (req.method === 'OPTIONS') {
    send(204);
    return true;
  }

  // Rota 90: sem Authorization. Assinatura errada responde 404; vencida, 410; sem autorização, 403.
  if (path.endsWith('/content') && req.method === 'GET') {
    const id = path.split('/')[3];
    const photo = state.photos.get(id);
    const sig = url.searchParams.get('sig') ?? '';
    if (!photo || sig !== photo.sig || url.searchParams.get('exp') !== String(photo.exp)) return failed(404, 'NOT_FOUND');
    if (photo.exp < Math.floor(Date.now() / 1000)) return failed(410, 'LINK_EXPIRED');
    const kind = consentKindOf(photo);
    if (consentOf(kind) !== 'granted') return failed(403, 'CONSENT_REQUIRED', [{ kinds: [kind] }]);
    state.contentServed += 1;
    res.writeHead(200, { ...CORS, 'content-type': 'image/jpeg', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
    res.end(photo.bytes);
    return true;
  }

  const session = ctx.sessionOf(req);
  if (!session) return failed(401, 'AUTH_REQUIRED');
  if (session.revoked) return failed(401, 'AUTH_SESSION_REVOKED');
  const consentRequired = () => failed(403, 'CONSENT_REQUIRED', [{ kinds: ['health_diary'] }]);

  if (path === '/v1/athletes/me/photos' && req.method === 'POST') {
    const parts = multipart(await ctx.readBody(req), req.headers['content-type']);
    if (!parts?.file || !['meal', 'album'].includes(parts.purpose?.toString())) return failed(400, 'VALIDATION_FAILED');
    const purpose = parts.purpose.toString();
    const angle = parts.angle?.toString() ?? null;
    const takenOn = parts.takenOn?.toString() ?? null;
    // Foto de álbum (HIST-ET-026): ângulo e dia real de 2000-01-01 até amanhã (UTC); depois, a autorização (c).
    if (purpose === 'album' && (!ANGLES.includes(angle) || !realDay(takenOn) || takenOn < '2000-01-01' || takenOn > tomorrowUtc())) {
      return failed(422, 'VALIDATION_FAILED');
    }
    if (purpose === 'album' && state.album !== 'granted') return failed(403, 'CONSENT_REQUIRED', [{ kinds: ['album'] }]);
    if (purpose === 'meal' && state.diary !== 'granted') return consentRequired();
    if (state.failUpload) {
      state.failUpload = false;
      return failed(503, 'STORAGE_UNAVAILABLE');
    }
    const bytes = Buffer.from(parts.file);
    if (bytes.length > 10 * 1024 * 1024) return failed(413, 'FILE_TOO_LARGE');
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (!jpeg) return failed(415, 'FILE_TYPE_INVALID');
    const { width, height } = jpegSize(bytes);
    const latin = bytes.toString('latin1');
    state.uploads.push({ purpose, angle, takenOn, bytes: bytes.length, width, height, jpeg, exif: latin.includes('Exif'), gps: latin.includes('GPS') });
    const photo = storePhoto({ bytes, purpose, email: session.email, angle: purpose === 'album' ? angle : null, takenOn: purpose === 'album' ? takenOn : null, width, height });
    return sent(201, photoDto(photo));
  }

  if (path.endsWith('/link') && req.method === 'GET') {
    const id = path.split('/')[3];
    const photo = state.photos.get(id);
    if (!photo || (photo.purpose === 'album' && photo.email !== session.email)) return failed(404, 'NOT_FOUND');
    const kind = consentKindOf(photo);
    if (consentOf(kind) !== 'granted') return failed(403, 'CONSENT_REQUIRED', [{ kinds: [kind] }]);
    return sent(200, issueLink(id));
  }

  if (path === '/v1/athletes/me/meals' && req.method === 'GET') {
    if (state.diary !== 'granted') return consentRequired();
    const items = [...state.meals.entries()].filter(([, meal]) => !meal.deleted).map(([id, meal]) => mealDto(id, meal))
      .filter(({ id }) => !url.searchParams.has('mealId') || id === url.searchParams.get('mealId'))
      .sort((a, b) => b.eatenAt.localeCompare(a.eatenAt));
    const answer = { items, nextCursor: null };
    finishPending(); // a próxima leitura já vê o resultado do trabalho
    return sent(200, answer);
  }

  if (analysisPath && req.method === 'POST') return analysisRoute(analysisPath[1], analysisPath[2] !== undefined, req, ctx, { sent, failed });
  return false;
}

// Fotos do álbum (HIST-ET-026). `mock-album.mjs` lê e apaga por estas funções; as rotas 88, 89 e 90 continuam só aqui.
const ANGLES = ['front', 'side', 'back'];
const DAY = /^\d{4}-\d\d-\d\d$/;
const realDay = (text) => typeof text === 'string' && DAY.test(text) && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text;
const tomorrowUtc = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const consentKindOf = (photo) => (photo.purpose === 'album' ? 'album' : 'health_diary');
const consentOf = (kind) => (kind === 'album' ? state.album : state.diary);

function storePhoto({ bytes, purpose, email, angle = null, takenOn = null, width, height }) {
  const id = `00000000-0000-7000-8000-0000230${String(state.nextPhoto++).padStart(5, '0')}`;
  const photo = { id, bytes, sig: null, exp: 0, purpose, email, angle, takenOn, width, height, createdAt: new Date().toISOString() };
  state.photos.set(id, photo);
  return photo;
}
const photoDto = ({ id, purpose, angle, takenOn, width, height, bytes, createdAt }) => ({ id, purpose, angle, takenOn, width, height, bytes: bytes.length, createdAt });

/** Link de 300 s da rota 89 (ou de cada lado da rota 94). Cada link novo troca a assinatura: o anterior deixa de abrir. */
export function issueLink(id) {
  const photo = state.photos.get(id);
  photo.exp = Math.floor(Date.now() / 1000) + 300;
  const u = `${TENANT}.${'00000000-0000-7000-8000-000000000001'}`;
  photo.sig = createHmac('sha256', SECRET).update(`photo.${id}.${u}.${photo.exp}`).digest('hex');
  state.linksIssued += 1;
  return { url: `/v1/photos/${id}/content?exp=${photo.exp}&u=${u}&sig=${photo.sig}`, expiresAt: new Date(photo.exp * 1000).toISOString() };
}

/** Estado das autorizações do álbum e de `health_diary` no pacote. */
export const albumConsents = () => ({ album: state.album, albumCoach: state.albumCoach, diary: state.diary });

/** Fotos ativas do álbum do aluno, na ordem da rota 93: takenOn e depois createdAt, decrescentes. */
export const albumPhotosOf = (email) =>
  [...state.photos.values()].filter((photo) => photo.purpose === 'album' && photo.email === email)
    .sort((a, b) => b.takenOn.localeCompare(a.takenOn) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));

/** Apaga fotos (rota 95): a foto some de todas as rotas na hora. */
export const dropPhotos = (ids) => void ids.forEach((id) => state.photos.delete(id));

/** Faz o link de uma foto vencer, como se 300 s tivessem passado (teste do 410). */
export function expireLinks(id) {
  const photo = state.photos.get(id);
  if (photo) photo.exp = Math.floor(Date.now() / 1000) - 1;
}

/** Controle do teste: foto de álbum guardada como se viesse de outro aparelho. `bytes` é um JPEG pequeno. */
export const seedAlbumPhoto = ({ email, angle, takenOn, bytes }) =>
  storePhoto({ bytes, purpose: 'album', email, angle, takenOn, ...jpegSize(bytes) });

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const NUMBERS = { kcal: [10_000, true], proteinG: [1_000, false], carbsG: [1_000, false], fatG: [1_000, false] };

/** Rotas 86 (pedir) e 87 (confirmar), na ordem de verificações do contrato. */
async function analysisRoute(mealId, confirm, req, ctx, { sent, failed }) {
  const body = await ctx.readJson(req);
  if (!UUID.test(mealId)) return failed(400, 'VALIDATION_FAILED');
  // Rota 86: a chave de idempotência é conferida antes de tudo; a mesma chave devolve a resposta guardada.
  const key = req.headers['idempotency-key'];
  if (!confirm && (typeof key !== 'string' || !UUID.test(key))) return failed(422, 'VALIDATION_FAILED');
  if (!confirm && state.keys.has(key)) return sent(202, state.keys.get(key));
  if (!confirm && !state.realPhotoAi) return failed(403, 'FEATURE_DISABLED');
  if (confirm) {
    const keys = body ? Object.keys(body) : [];
    const numbersOk = Object.entries(NUMBERS).every(([key, [max, integer]]) =>
      typeof body?.[key] === 'number' && body[key] >= 0 && body[key] <= max && (!integer || Number.isInteger(body[key])));
    const descriptionOk = body?.description === undefined || (typeof body.description === 'string' && body.description.trim().length > 0);
    if (!numbersOk || !descriptionOk || keys.some((key) => !(key in NUMBERS) && key !== 'description')) return failed(400, 'VALIDATION_FAILED');
  } else if (body !== null && Object.keys(body).length > 0) return failed(400, 'VALIDATION_FAILED');
  if (state.mealAi !== 'granted') return failed(403, 'CONSENT_REQUIRED', [{ kinds: ['meal_ai'] }]);
  if (state.diary !== 'granted') return failed(403, 'CONSENT_REQUIRED', [{ kinds: ['health_diary'] }]);
  const meal = state.meals.get(mealId);
  if (!meal || meal.deleted) return failed(404, 'NOT_FOUND');
  const last = state.analyses.get(mealId);

  if (confirm) {
    if (last?.status !== 'ready') return failed(409, 'CONFLICT');
    meal.data = { ...meal.data, kcal: body.kcal, proteinG: body.proteinG, carbsG: body.carbsG, fatG: body.fatG, description: body.description ?? meal.data.description };
    Object.assign(meal, { rev: meal.rev + 1, confirmed: true, source: 'ai' });
    state.analyses.set(mealId, { ...last, status: 'confirmed' });
    return sent(200, mealDto(mealId, meal));
  }

  if (!meal.data.photoId) return failed(422, 'VALIDATION_FAILED');
  if (last?.status === 'pending') return failed(409, 'CONFLICT');
  const answer = { aiRequestId: randomUUID(), analysisId: randomUUID() };
  state.analyses.set(mealId, { id: answer.analysisId, status: 'pending', ...EMPTY_ESTIMATE, failureCode: null });
  state.keys.set(key, answer);
  return sent(202, answer);
}

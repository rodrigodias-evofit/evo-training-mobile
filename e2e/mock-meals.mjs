// Refeições e fotos para a API de mentira (HIST-ET-023): rotas 84, 88, 89 e 90 e a entidade `meal` da rota 64.
// Só roda em teste. Os ids de foto usam a faixa própria `…0000230…` para não colidir com outras histórias.
import { Buffer } from 'node:buffer';
import { createHmac, randomBytes } from 'node:crypto';

const TENANT = '00000000-0000-7000-8000-000000000100';
const SECRET = randomBytes(32);
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, x-evo-client',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
};

let state;
function reset() {
  state = {
    diary: 'none', // estado de health_diary no pacote: granted, declined, revoked, none ou stale
    failUpload: false,
    photos: new Map(), // id -> { bytes, sig, exp, ownerId }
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

const mealDto = (id, { rev, data, confirmed }) => ({
  id, eatenAt: data.eatenAt, kind: data.kind, description: data.description, kcal: data.kcal, proteinG: data.proteinG, carbsG: data.carbsG,
  fatG: data.fatG, confirmed, source: 'manual', photoId: data.photoId, rev, analysis: null,
});

/** Liga o pacote e a rota 64 de `mock-training.mjs` às refeições. */
export const mealsExtension = {
  pack(pack) {
    pack.consents.health_diary = state.diary;
  },
  etag: () => `-diario-${state.diary}`,
  apply(op, base) {
    if (op.entity !== 'meal') return null;
    if (!op.deleted && state.diary !== 'granted') return { ...base, result: 'rejected', action: 'retry_after_consent', code: 'CONSENT_REQUIRED' };
    const known = state.meals.get(op.id);
    if (known && op.rev === known.rev) return { ...base, result: 'duplicate', action: 'remove', serverRev: known.rev };
    if (known && op.rev < known.rev) return { ...base, result: 'stale', action: 'remove', serverRev: known.rev };
    if (op.deleted) {
      if (known?.data.photoId) state.photos.delete(known.data.photoId);
      state.meals.set(op.id, { rev: op.rev, deleted: true, data: { ...op.data, description: '', kcal: null, proteinG: null, carbsG: null, fatG: null, photoId: null }, confirmed: true });
      return { ...base, result: 'applied', action: 'remove', serverRev: op.rev };
    }
    const photoOk = op.data.photoId === null || state.photos.has(op.data.photoId);
    state.meals.set(op.id, { rev: op.rev, deleted: false, data: { ...op.data, photoId: photoOk ? op.data.photoId : null }, confirmed: true });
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
  const isOurs = path === '/v1/athletes/me/photos' || path === '/v1/athletes/me/meals' || isPhoto;

  if (path === '/__reset' && req.method === 'POST') {
    reset();
    return false; // os outros mocks também limpam
  }
  if (path === '/__meals' && req.method === 'POST') {
    const body = (await ctx.readJson(req)) ?? {};
    if (typeof body.diary === 'string') state.diary = body.diary;
    if (typeof body.failUpload === 'boolean') state.failUpload = body.failUpload;
    send(204);
    return true;
  }
  if (path === '/__meals' && req.method === 'GET') {
    const live = [...state.meals.entries()].filter(([, meal]) => !meal.deleted).map(([id, meal]) => mealDto(id, meal));
    send(200, { uploads: state.uploads, meals: live, contentServed: state.contentServed });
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
    if (state.diary !== 'granted') return failed(403, 'CONSENT_REQUIRED', [{ kinds: ['health_diary'] }]);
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
    if (parts.purpose.toString() === 'album') return failed(422, 'VALIDATION_FAILED');
    if (state.diary !== 'granted') return consentRequired();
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
    state.uploads.push({ bytes: bytes.length, width, height, jpeg, exif: latin.includes('Exif'), gps: latin.includes('GPS') });
    const id = `00000000-0000-7000-8000-0000230${String(state.nextPhoto++).padStart(5, '0')}`;
    state.photos.set(id, { bytes, sig: null, exp: 0 });
    return sent(201, { id, purpose: 'meal', angle: null, takenOn: null, width, height, bytes: bytes.length, createdAt: new Date().toISOString() });
  }

  if (path.endsWith('/link') && req.method === 'GET') {
    const id = path.split('/')[3];
    const photo = state.photos.get(id);
    if (!photo) return failed(404, 'NOT_FOUND');
    if (state.diary !== 'granted') return consentRequired();
    photo.exp = Math.floor(Date.now() / 1000) + 300;
    const u = `${TENANT}.${'00000000-0000-7000-8000-000000000001'}`;
    photo.sig = createHmac('sha256', SECRET).update(`photo.${id}.${u}.${photo.exp}`).digest('hex');
    return sent(200, { url: `/v1/photos/${id}/content?exp=${photo.exp}&u=${u}&sig=${photo.sig}`, expiresAt: new Date(photo.exp * 1000).toISOString() });
  }

  if (path === '/v1/athletes/me/meals' && req.method === 'GET') {
    if (state.diary !== 'granted') return consentRequired();
    const items = [...state.meals.entries()].filter(([, meal]) => !meal.deleted).map(([id, meal]) => mealDto(id, meal))
      .sort((a, b) => b.eatenAt.localeCompare(a.eatenAt));
    return sent(200, { items, nextCursor: null });
  }
  return false;
}

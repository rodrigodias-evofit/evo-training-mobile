// Álbum de evolução para a API de mentira (HIST-ET-026): rotas 93, 94, 95 e 96 e os controles do teste.
// Este arquivo é o único dono dessas rotas. As fotos, a rota 88 (`purpose=album`), as rotas 89 e 90 e as autorizações do pacote
// continuam em `mock-meals.mjs`; daqui só se lê e apaga pelas funções que ele exporta. A medida do dia vem de `mock-measurements.mjs`.
// Só roda em teste. Nenhuma foto, id de foto ou dado do álbum vai para o console.
import { Buffer } from 'node:buffer';
import { albumConsents, albumPhotosOf, dropPhotos, expireLinks, issueLink, seedAlbumPhoto } from './mock-meals.mjs';
import { measurementOn } from './mock-measurements.mjs';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, x-evo-client',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
};
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
// JPEG de 8 × 6 px, sem metadados, para a semente do teste.
const TINY_JPEG = Buffer.from(
  'ffd8ffe000104a46494600010100004800480000ffc00011080006000803012200021101031101ffc4001f0000010501010101010100000000000000000102030405060708090a0bffc400b5100002010303020403050504040000017d01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9faffc4001f0100030101010101010101010000000000000102030405060708090a0bffc400b51100020102040403040705040400010277000102031104052131061241510761711322328108144291a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9faffdb0043000606060606060a06060a0e0a0a0a0e120e0e0e0e12171212121212171c1717171717171c1c1c1c1c1c1c1c22222222222227272727272c2c2c2c2c2c2c2c2c2cffdb0043010707070b0a0b130a0a132e1f1a1f2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2effdd00040001ffda000c03010002110311003f00b745145779c27fffd9',
  'hex',
);

let state;
function reset() {
  state = {
    failNextDelete: false, // a próxima rota 95 responde 500: a tela devolve as fotos
    deletes: 0, // chamadas da rota 95 atendidas
    bodyFatCalls: 0, // chamadas da rota 96: o aplicativo nunca a chama
  };
}
reset();

/** Hoje em Brasília, deslocado em dias, em AAAA-MM-DD. */
const dayFrom = (delta) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(Date.now() + delta * 86_400_000));
const dtoOf = ({ id, angle, takenOn, width, height, createdAt }) => ({ photoId: id, angle, takenOn, width, height, createdAt });

/**
 * Atende as rotas do álbum. Devolve `true` quando respondeu.
 * `ctx`: `readJson(req)` e `sessionOf(req)` (a sessão aberta, com o aluno, ou nulo).
 */
export async function handleAlbum(req, res, ctx) {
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
  // Controle do teste: fotos de outro aparelho (`daysAgo` vira a data) e a falha da próxima rota 95.
  if (path === '/__album' && req.method === 'POST') {
    const { email, seed, failNextDelete, expireLinksOf } = (await ctx.readJson(req)) ?? {};
    for (const one of Array.isArray(seed) ? seed : []) seedAlbumPhoto({ email, angle: one.angle, takenOn: dayFrom(-one.daysAgo), bytes: TINY_JPEG });
    if (typeof failNextDelete === 'boolean') state.failNextDelete = failNextDelete;
    if (typeof expireLinksOf === 'string') for (const photo of albumPhotosOf(expireLinksOf)) expireLinks(photo.id);
    return send(204);
  }
  if (path === '/__album' && req.method === 'GET') {
    const email = url.searchParams.get('email') ?? '';
    return send(200, { photos: albumPhotosOf(email).map(dtoOf), deletes: state.deletes, bodyFatCalls: state.bodyFatCalls });
  }

  const list = /^\/v1\/athletes\/([^/]+)\/album$/.exec(path);
  const isCompare = path === '/v1/athletes/me/album/compare';
  const isBodyFat = path === '/v1/athletes/me/body-fat';
  if (!list && !isCompare && !isBodyFat) return false;
  if (req.method === 'OPTIONS') return send(204);
  const session = ctx.sessionOf(req);
  if (!session) return fail(401, 'AUTH_REQUIRED');
  if (session.revoked) return fail(401, 'AUTH_SESSION_REVOKED');
  const { album, diary } = albumConsents();
  const own = albumPhotosOf(session.email);

  // Rota 96: sempre desligada. Não lê o corpo nem o banco.
  if (isBodyFat && req.method === 'POST') {
    state.bodyFatCalls += 1;
    return fail(403, 'FEATURE_DISABLED');
  }

  // Rota 93: só metadados, nunca link. O aplicativo é só do aluno: outro `athleteId` responde 404.
  if (list && req.method === 'GET') {
    if (list[1] !== 'me') return fail(404, 'NOT_FOUND');
    const limit = url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : 50;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) return fail(400, 'VALIDATION_FAILED');
    if (album !== 'granted') return fail(403, 'CONSENT_REQUIRED', [{ kinds: ['album'] }]);
    return send(200, { items: own.slice(0, limit).map(dtoOf), nextCursor: null });
  }

  // Rota 95: apagar não exige autorização. Algum id que não é foto do álbum deste aluno: nada é apagado.
  if (list && list[1] === 'me' && req.method === 'DELETE') {
    const raw = url.searchParams.get('ids');
    const ids = raw === null ? own.map(({ id }) => id) : raw.split(',');
    if (raw !== null && (ids.length === 0 || ids.length > 100 || !ids.every((id) => UUID.test(id)))) return fail(400, 'VALIDATION_FAILED');
    if (state.failNextDelete) {
      state.failNextDelete = false;
      return fail(500, 'INTERNAL');
    }
    const mine = new Set(own.map(({ id }) => id));
    if (!ids.every((id) => mine.has(id))) return fail(404, 'NOT_FOUND');
    dropPhotos(ids);
    state.deletes += 1;
    return send(202, { deleted: ids.length });
  }

  // Rota 94: duas fotos ativas do próprio álbum, diferentes e do mesmo ângulo. Cada lado leva um link e a medida do dia.
  if (isCompare && req.method === 'GET') {
    const a = own.find(({ id }) => id === url.searchParams.get('a'));
    const b = own.find(({ id }) => id === url.searchParams.get('b'));
    if (!url.searchParams.get('a') || !url.searchParams.get('b')) return fail(400, 'VALIDATION_FAILED');
    if (album !== 'granted') return fail(403, 'CONSENT_REQUIRED', [{ kinds: ['album'] }]);
    if (!a || !b) return fail(404, 'NOT_FOUND');
    if (a.id === b.id || a.angle !== b.angle) return fail(422, 'COMPARE_INVALID');
    const side = (photo) => ({
      photoId: photo.id, takenOn: photo.takenOn, angle: photo.angle, link: issueLink(photo.id),
      measurements: diary === 'granted' ? measurementOn(session.email, photo.takenOn) : null,
    });
    return send(200, { a: side(a), b: side(b) });
  }
  return fail(404, 'NOT_FOUND');
}

import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { read } from '@/core/api/http';
import { contentUrl, type AlbumFields, type PhotoApi, type UploadAnswer } from '@/core/media/photo-upload';
import type { ProcessedPhoto } from '@/core/media/photo-source';

/**
 * Rotas do álbum (HIST-ET-026): 88 (`purpose=album`), 89, 93, 94 e 95. A rota 96 (estimativa) responde sempre desligada,
 * e o aplicativo não a chama. Nenhuma função daqui escreve em registro, console ou telemetria, nem guarda a imagem em arquivo.
 */
export type AlbumPhoto = components['schemas']['AlbumPhotoDto'];
export type Angle = AlbumPhoto['angle'];
export type CompareSide = components['schemas']['CompareSideDto'];
export const ANGLES: readonly Angle[] = ['front', 'side', 'back'];

export type AlbumFailure = 'offline' | 'consent' | 'forbidden' | 'error';
export type AlbumList = { ok: true; items: AlbumPhoto[] } | { ok: false; reason: AlbumFailure };

const failureOf = (status: number, code: string | null): AlbumFailure =>
  status === 403 ? (code === 'CONSENT_REQUIRED' ? 'consent' : 'forbidden') : 'error';

/** Página de 100 da rota 93. O limite de páginas só protege contra um cursor que não termina. */
const PAGE_LIMIT = 100;
const MAX_PAGES = 100;

/** Rota 93 do próprio aluno, todas as páginas. Só metadados: a lista nunca traz link. */
export async function fetchAlbum(client: ApiClient): Promise<AlbumList> {
  const items: AlbumPhoto[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const answer = await read(() =>
      client.GET('/v1/athletes/{athleteId}/album', { params: { path: { athleteId: 'me' }, query: { limit: PAGE_LIMIT, ...(cursor ? { cursor } : {}) } } }));
    if (answer.status === 'network') return { ok: false, reason: 'offline' };
    if (answer.status === 'foreign') return { ok: false, reason: 'error' };
    const data = answer.data as { items?: AlbumPhoto[]; nextCursor?: string | null } | undefined;
    if (answer.status !== 200) return { ok: false, reason: failureOf(answer.status, answer.code) };
    if (!Array.isArray(data?.items)) return { ok: false, reason: 'error' };
    items.push(...data.items);
    if (!data.nextCursor || data.nextCursor === cursor) return { ok: true, items };
    cursor = data.nextCursor;
  }
  return { ok: true, items };
}

export type DeleteAnswer = { ok: true; deleted: number } | { ok: false; reason: AlbumFailure | 'gone' };
/** Até 100 ids por chamada (contrato da rota 95). */
export const DELETE_LIMIT = 100;

/** Rota 95. `null` apaga o álbum inteiro; uma lista apaga só essas fotos, de 100 em 100. Apagar não exige a autorização. */
export async function deleteAlbumPhotos(client: ApiClient, ids: readonly string[] | null): Promise<DeleteAnswer> {
  const chunks: (string[] | null)[] = [];
  if (ids === null) chunks.push(null);
  else for (let i = 0; i < ids.length; i += DELETE_LIMIT) chunks.push(ids.slice(i, i + DELETE_LIMIT));
  let deleted = 0;
  for (const chunk of chunks) {
    const answer = await read(() => client.DELETE('/v1/athletes/me/album', { params: { query: chunk ? { ids: chunk.join(',') } : {} } }));
    if (answer.status === 'network') return { ok: false, reason: 'offline' };
    if (answer.status === 'foreign') return { ok: false, reason: 'error' };
    if (answer.status === 404) return { ok: false, reason: 'gone' };
    const count = (answer.data as { deleted?: unknown } | undefined)?.deleted;
    if (answer.status !== 202 || typeof count !== 'number') return { ok: false, reason: failureOf(answer.status, answer.code) };
    deleted += count;
  }
  return { ok: true, deleted };
}

export interface CompareResult {
  a: CompareSide & { url: string };
  b: CompareSide & { url: string };
}
export type CompareAnswer = { ok: true; result: CompareResult } | { ok: false; reason: AlbumFailure | 'invalid' | 'gone' };

/** Rota 94: duas fotos do mesmo ângulo, com um link de 300 s para cada lado e a medida do dia da foto. */
export async function compareAlbumPhotos(client: ApiClient, baseUrl: string, a: string, b: string): Promise<CompareAnswer> {
  const answer = await read(() => client.GET('/v1/athletes/me/album/compare', { params: { query: { a, b } } }));
  if (answer.status === 'network') return { ok: false, reason: 'offline' };
  if (answer.status === 'foreign') return { ok: false, reason: 'error' };
  if (answer.status === 422) return { ok: false, reason: 'invalid' };
  if (answer.status === 404) return { ok: false, reason: 'gone' };
  if (answer.status !== 200) return { ok: false, reason: failureOf(answer.status, answer.code) };
  const data = answer.data as { a?: CompareSide; b?: CompareSide } | undefined;
  const urlA = contentUrl(baseUrl, data?.a?.link?.url);
  const urlB = contentUrl(baseUrl, data?.b?.link?.url);
  if (!data?.a || !data.b || !urlA || !urlB) return { ok: false, reason: 'error' };
  return { ok: true, result: { a: { ...data.a, url: urlA }, b: { ...data.b, url: urlB } } };
}

/** Rota 88 com `purpose=album`. A foto já passou pelo `PhotoProcessor` (lado maior 1600 px, JPEG, sem EXIF). */
export const uploadAlbumPhoto = (photos: PhotoApi, photo: ProcessedPhoto, fields: AlbumFields): Promise<UploadAnswer> => photos.upload(photo, fields);

export type ImageAnswer = { ok: true; uri: string } | { ok: false; reason: 'expired' | 'consent' | 'gone' | 'offline' | 'error' };

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Base64 dos bytes, sem depender de `btoa` nem de `Buffer`. */
export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const [x, y, z] = [bytes[i]!, bytes[i + 1], bytes[i + 2]];
    out += BASE64[x >> 2]! + BASE64[((x & 3) << 4) | ((y ?? 0) >> 4)]!;
    out += y === undefined ? '=' : BASE64[((y & 15) << 2) | ((z ?? 0) >> 6)]!;
    out += z === undefined ? '=' : BASE64[z & 63]!;
  }
  return out;
}

/**
 * Lê os bytes da rota 90 e devolve um endereço `data:` que só existe na memória da tela.
 * O pedido usa `cache: 'no-store'`, e a rota 90 responde `Cache-Control: private, no-store`: a imagem não vai para arquivo,
 * galeria nem cache de imagem do aparelho. Ao fechar a tela, o endereço some com ela.
 */
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export async function loadImage(url: string, fetcher: Fetcher = (input, init) => fetch(input, init)): Promise<ImageAnswer> {
  let response: Response;
  try {
    response = await fetcher(url, { cache: 'no-store' });
  } catch {
    return { ok: false, reason: 'offline' };
  }
  if (response.status === 410) return { ok: false, reason: 'expired' };
  if (response.status === 403) return { ok: false, reason: 'consent' };
  if (response.status === 404) return { ok: false, reason: 'gone' };
  if (response.status !== 200 || !(response.headers.get('content-type') ?? '').startsWith('image/jpeg')) return { ok: false, reason: 'error' };
  try {
    return { ok: true, uri: `data:image/jpeg;base64,${toBase64(new Uint8Array(await response.arrayBuffer()))}` };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

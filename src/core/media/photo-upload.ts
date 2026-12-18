import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { read } from '@/core/api/http';
import { ExpoPhotoProcessor } from './expo-photo-processor';
import { FakePhotoSource } from './fake-photo-source';
import type { PhotoProcessor, PhotoSource, PickedPhoto, ProcessedPhoto } from './photo-source';

export type PhotoDto = components['schemas']['PhotoDto'];

/** Por que o envio falhou. A tela escolhe o texto; nenhum motivo leva a foto ou o conteúdo da refeição. */
export type PhotoFailure = 'offline' | 'consent' | 'too_large' | 'type' | 'rate' | 'storage' | 'session' | 'error';
export type UploadAnswer = { ok: true; photo: PhotoDto } | { ok: false; reason: PhotoFailure };
export type LinkAnswer = { ok: true; url: string } | { ok: false; reason: 'offline' | 'consent' | 'gone' | 'error' };

export interface PhotoApi {
  /** Rota 88 (`purpose=meal`). A foto precisa estar reduzida. */
  upload(photo: ProcessedPhoto): Promise<UploadAnswer>;
  /** Rota 89. Devolve o endereço completo da rota 90, válido por 300 s. */
  link(photoId: string): Promise<LinkAnswer>;
}

/** Endereço da API, o mesmo de `@/core/api`. */
export const apiBaseUrl = () => process.env.EXPO_PUBLIC_API_BASE_URL || 'http://127.0.0.1:4310';

const LINK_PATH = /^\/v1\/photos\/[0-9a-f-]{36}\/content\?[A-Za-z0-9=&.\-_%]+$/;

/** Corpo multipart. No aparelho, o `FormData` do React Native lê o arquivo pelo `uri`; na web, o `blob:` vira `Blob`. */
async function formOf(photo: ProcessedPhoto, web: boolean): Promise<FormData> {
  const form = new FormData();
  form.append('purpose', 'meal');
  if (web) form.append('file', await (await fetch(photo.uri)).blob(), 'refeicao.jpg');
  else form.append('file', { uri: photo.uri, name: 'refeicao.jpg', type: 'image/jpeg' } as unknown as Blob);
  return form;
}

const FAILURE: Record<number, PhotoFailure> = { 401: 'session', 403: 'consent', 413: 'too_large', 415: 'type', 429: 'rate', 503: 'storage' };

export function createPhotoApi(client: ApiClient, baseUrl: string, web = Platform.OS === 'web'): PhotoApi {
  return {
    async upload(photo) {
      let form: FormData;
      try {
        form = await formOf(photo, web);
      } catch {
        return { ok: false, reason: 'error' };
      }
      const answer = await read(() => client.POST('/v1/athletes/me/photos', { body: { file: '', purpose: 'meal' }, bodySerializer: () => form }));
      if (answer.status === 'network') return { ok: false, reason: 'offline' };
      if (answer.status === 'foreign') return { ok: false, reason: 'error' };
      const data = answer.data as PhotoDto | undefined;
      if (answer.status === 201 && typeof data?.id === 'string') return { ok: true, photo: data };
      return { ok: false, reason: FAILURE[answer.status] ?? 'error' };
    },
    async link(photoId) {
      const answer = await read(() => client.GET('/v1/photos/{photoId}/link', { params: { path: { photoId } } }));
      if (answer.status === 'network') return { ok: false, reason: 'offline' };
      if (answer.status === 'foreign') return { ok: false, reason: 'error' };
      if (answer.status === 403) return { ok: false, reason: 'consent' };
      if (answer.status === 404) return { ok: false, reason: 'gone' };
      const url = (answer.data as { url?: unknown } | undefined)?.url;
      // Só o caminho da rota 90 vale: um endereço de outro lugar nunca vira imagem na tela.
      if (answer.status !== 200 || typeof url !== 'string' || !LINK_PATH.test(url)) return { ok: false, reason: 'error' };
      return { ok: true, url: `${baseUrl.replace(/\/$/, '')}${url}` };
    },
  };
}

/** Câmera e galeria do aparelho. O seletor devolve a foto sem EXIF (`exif: false`); o processador a reduz depois. */
export class DevicePhotoSource implements PhotoSource {
  async pick(from: 'camera' | 'library'): Promise<PickedPhoto | null> {
    const permission = from === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return null;
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], exif: false, quality: 1, allowsMultipleSelection: false };
    const result = from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.canceled ? null : result.assets[0];
    return asset ? { uri: asset.uri, width: asset.width, height: asset.height } : null;
  }
}

const deviceSize = async (uri: string) => new File(uri).size;
const webSize = async (uri: string) => (await (await fetch(uri)).blob()).size;

/** Fonte e processador da plataforma. Na web (teste), o seletor de arquivo e o canvas. */
export function platformPhotoDeps(web = Platform.OS === 'web'): { source: PhotoSource; processor: PhotoProcessor } {
  return web
    ? { source: new FakePhotoSource(), processor: new ExpoPhotoProcessor(webSize) }
    : { source: new DevicePhotoSource(), processor: new ExpoPhotoProcessor(deviceSize) };
}

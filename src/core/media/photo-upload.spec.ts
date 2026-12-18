import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '@/api/client';
import { createPhotoApi } from './photo-upload';
import type { ProcessedPhoto } from './photo-source';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-file-system', () => ({ File: class {} }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' }, ImageManipulator: {} }));

// HIST-ET-023: cliente das rotas 88 e 89. Roda no Node: o FormData do jsdom não vira corpo de pedido.
const API = 'http://api.test';
const uuid = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('rotas 88 e 89 no aparelho', () => {
  const photo: ProcessedPhoto = { uri: 'data:image/jpeg;base64,/9j/4AAQ', width: 10, height: 10, bytes: 6 };
  let client: ApiClient;
  beforeEach(() => void (client = createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' })));

  it('envia multipart com purpose=meal e o arquivo JPEG; traduz as falhas', async () => {
    const seen: { purpose?: unknown; type?: string; auth?: string | null } = {};
    server.use(http.post(`${API}/v1/athletes/me/photos`, async ({ request }) => {
      // O tipo FormData do React Native não declara `get`; o do Node (msw) tem.
      const form = (await request.formData()) as unknown as { get(name: string): unknown };
      const file = form.get('file');
      Object.assign(seen, { purpose: form.get('purpose'), type: file instanceof Blob ? file.type : typeof file, auth: request.headers.get('Authorization') });
      return HttpResponse.json({ id: uuid(55), purpose: 'meal', angle: null, takenOn: null, width: 10, height: 10, bytes: 6, createdAt: '2027-03-01T12:00:00.000Z' }, { status: 201 });
    }));
    const api = createPhotoApi(client, API, true);
    expect(await api.upload(photo)).toMatchObject({ ok: true, photo: { id: uuid(55) } });
    expect(seen).toEqual({ purpose: 'meal', type: 'image/jpeg', auth: 'Bearer token-de-teste' });
    for (const [reply, reason] of [
      [() => HttpResponse.json({ error: { code: 'STORAGE_UNAVAILABLE' } }, { status: 503 }), 'storage'],
      [() => HttpResponse.json({ error: { code: 'FILE_TOO_LARGE' } }, { status: 413 }), 'too_large'],
      [() => HttpResponse.json({ error: { code: 'CONSENT_REQUIRED' } }, { status: 403 }), 'consent'],
      [() => HttpResponse.error(), 'offline'],
    ] as const) {
      server.use(http.post(`${API}/v1/athletes/me/photos`, reply));
      expect(await api.upload(photo)).toEqual({ ok: false, reason });
    }
  });

  it('link: junta o endereço da API ao caminho da rota 90; outro endereço nunca vira imagem', async () => {
    const path = `/v1/photos/${uuid(55)}/content?exp=1800000000&u=${uuid(1)}.${uuid(2)}&sig=${'a'.repeat(64)}`;
    server.use(http.get(`${API}/v1/photos/${uuid(55)}/link`, () => HttpResponse.json({ url: path, expiresAt: '2027-03-01T12:05:00.000Z' })));
    const api = createPhotoApi(client, API, true);
    expect(await api.link(uuid(55))).toEqual({ ok: true, url: `${API}${path}` });
    server.use(http.get(`${API}/v1/photos/${uuid(55)}/link`, () => HttpResponse.json({ url: 'https://outro.exemplo/x.jpg', expiresAt: '2027-03-01T12:05:00.000Z' })));
    expect(await api.link(uuid(55))).toEqual({ ok: false, reason: 'error' });
    server.use(http.get(`${API}/v1/photos/${uuid(55)}/link`, () => HttpResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 })));
    expect(await api.link(uuid(55))).toEqual({ ok: false, reason: 'gone' });
  });
});


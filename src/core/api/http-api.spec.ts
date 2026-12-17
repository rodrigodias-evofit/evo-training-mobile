import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApiClient } from '@/api/client';
import { packWith } from '@/core/sync/testing/harness';
import { createPackApi } from './pack-api';
import { createPdfApi } from './pdf-api';
import { createSyncApi } from './sync-api';

const API = 'http://api.test';
const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

// O cliente nasce depois de server.listen(): o openapi-fetch guarda o fetch global na criação.
let syncApi: ReturnType<typeof createSyncApi>;
let packApi: ReturnType<typeof createPackApi>;
let pdfApi: ReturnType<typeof createPdfApi>;
beforeAll(() => {
  const client = createApiClient({ baseUrl: API, getToken: async () => 'token-do-cofre' });
  syncApi = createSyncApi(client);
  packApi = createPackApi(client);
  pdfApi = createPdfApi(client);
});
const error = (status: number, code: string, retryAfterSec: number | null = null, headers: Record<string, string> = {}) =>
  HttpResponse.json({ error: { code, message: 'm', details: [], requestId: 'r', retryAfterSec } }, { status, headers });
const op = { seq: 1, entity: 'set', id: '00000000-0000-7000-8000-000000000001', rev: 1, deleted: false, data: {} };
const body = { deviceId: '00000000-0000-7000-8000-00000000d001', ops: [op] };

describe('critério 13: cliente HTTP do envio e do pacote', () => {
  it('envia Authorization e X-Evo-Client; 200 devolve os resultados', async () => {
    const seen: Record<string, string | null> = {};
    server.use(http.post(`${API}/v1/sync/batch`, ({ request }) => {
      seen.auth = request.headers.get('Authorization');
      seen.client = request.headers.get('X-Evo-Client');
      return HttpResponse.json({ results: [{ seq: 1, entity: 'set', id: op.id, result: 'applied', action: 'remove', serverRev: 1 }] });
    }));
    expect(await syncApi.postBatch(body)).toMatchObject({ status: 200, results: [{ action: 'remove' }] });
    expect(seen.auth).toBe('Bearer token-do-cofre');
    expect(seen.client).toMatch(/^mobile\/\d+\.\d+\.\d+$/);
  });

  it.each([
    [() => error(413, 'BATCH_TOO_LARGE'), { status: 413 }],
    [() => error(429, 'RATE_LIMITED', 42), { status: 429, retryAfterSec: 42 }],
    [() => error(429, 'RATE_LIMITED', null, { 'Retry-After': '17' }), { status: 429, retryAfterSec: 17 }],
    [() => error(401, 'AUTH_SESSION_REVOKED'), { status: 401 }],
    [() => error(401, 'OUTRO'), { status: 'network' }],
    [() => error(400, 'VALIDATION_FAILED'), { status: 'bad-request' }],
    [() => error(422, 'VALIDATION_FAILED'), { status: 422 }],
    [() => error(500, 'INTERNAL'), { status: 'server' }],
    [() => error(503, 'INTERNAL'), { status: 'server' }],
    [() => HttpResponse.error(), { status: 'network' }],
    [() => new HttpResponse('<html>login da rede</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }), { status: 'network' }],
  ] as const)('interpreta a resposta %#', async (reply, expected) => {
    server.use(http.post(`${API}/v1/sync/batch`, reply));
    expect(await syncApi.postBatch(body)).toEqual(expected);
  });

  it('pacote: manda If-None-Match; 304 sem corpo; 200 traz o ETag', async () => {
    const seen: (string | null)[] = [];
    const pack = packWith();
    server.use(http.get(`${API}/v1/athletes/me/offline-pack`, ({ request }) => {
      const tag = request.headers.get('If-None-Match');
      seen.push(tag);
      return tag === '"e1"' ? new HttpResponse(null, { status: 304 }) : HttpResponse.json(pack, { headers: { ETag: '"e1"' } });
    }));
    expect(await packApi.getPack(null)).toEqual({ status: 200, etag: '"e1"', pack });
    expect(await packApi.getPack('"e1"')).toEqual({ status: 304 });
    expect(seen).toEqual([null, '"e1"']);
  });

  it('pacote: 401 AUTH_SESSION_REVOKED e falta de rede', async () => {
    server.use(http.get(`${API}/v1/athletes/me/offline-pack`, () => error(401, 'AUTH_SESSION_REVOKED')));
    expect(await packApi.getPack(null)).toEqual({ status: 401 });
    server.use(http.get(`${API}/v1/athletes/me/offline-pack`, () => HttpResponse.error()));
    expect(await packApi.getPack(null)).toEqual({ status: 'network' });
  });

  it('PDF: meta=1 e o nome do Content-Disposition; resposta que não é PDF não vale', async () => {
    const id = '00000000-0000-7000-8000-000000000800';
    server.use(http.get(`${API}/v1/week-versions/${id}/pdf`, ({ request }) => {
      if (new URL(request.url).searchParams.get('meta') === '1') {
        return HttpResponse.json({ artifactId: id, status: 'ready', fileName: 'Aluno_Exemplo_Sem_3.pdf', pages: 2, bytes: 4, generatedAt: null, failureCode: null, problems: [], deliveredAt: null });
      }
      return new HttpResponse(new Uint8Array([37, 80, 68, 70]), {
        headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="Aluno_Exemplo_Sem_3.pdf"' },
      });
    }));
    expect(await pdfApi.meta(id)).toEqual({ status: 'ready' });
    const file = await pdfApi.file(id);
    expect(file.ok && file.fileName).toBe('Aluno_Exemplo_Sem_3.pdf');
    expect(file.ok && file.bytes.byteLength).toBe(4);
    server.use(http.get(`${API}/v1/week-versions/${id}/pdf`, () => error(409, 'PDF_NOT_READY')));
    expect(await pdfApi.file(id)).toEqual({ ok: false, offline: false });
  });
});

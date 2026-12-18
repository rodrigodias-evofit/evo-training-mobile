import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { call, type Answer } from '@/components/request';
import { fileNameOf, type PdfApi, type PdfStatus } from '@/core/api/pdf-api';
import { read } from '@/core/api/http';

export type AthleteWod = components['schemas']['AthleteWodDto'];
export type AthleteWodResult = components['schemas']['AthleteWodResult'];
export type WodBoard = components['schemas']['WodBoard'];

export interface WodApi {
  /** Rota 83: `GET /v1/athletes/me/wods`, os WOD dos últimos 14 dias. */
  list(): Promise<Answer<AthleteWod[]>>;
  /** `GET /v1/wods/:wodId/board`. Precisa de internet. */
  board(wodId: string): Promise<Answer<WodBoard>>;
  /** Rota 81 com `meta=1` e sem ele, na mesma forma do PDF da semana. */
  pdf: PdfApi;
}

export function createWodApi(client: ApiClient): WodApi {
  const path = (wodId: string) => ({ path: { wodId } });
  return {
    async list() {
      const answer = await call(client.GET('/v1/athletes/me/wods'), 200);
      return answer.ok ? { ok: true, data: answer.data.items } : answer;
    },
    board: (wodId) => call(client.GET('/v1/wods/{wodId}/board', { params: path(wodId) }), 200),
    pdf: {
      async meta(wodId) {
        const answer = await read(() => client.GET('/v1/wods/{wodId}/pdf', { params: { ...path(wodId), query: { meta: '1' } } }));
        if (answer.status === 'network') return { status: 'network' };
        const data = answer.status === 200 ? (answer.data as { status?: unknown } | undefined) : undefined;
        return typeof data?.status === 'string' ? { status: data.status as PdfStatus } : { status: 'error' };
      },
      async file(wodId) {
        const answer = await read(() => client.GET('/v1/wods/{wodId}/pdf', { params: path(wodId), parseAs: 'arrayBuffer' }));
        if (answer.status === 'network') return { ok: false, offline: true };
        if (answer.status === 'foreign' || answer.status !== 200) return { ok: false, offline: false };
        const type = answer.headers.get('Content-Type') ?? '';
        const fileName = fileNameOf(answer.headers.get('Content-Disposition'));
        const bytes = answer.data as ArrayBuffer | undefined;
        // Bytes de uma resposta de erro nunca viram PDF.
        if (!type.startsWith('application/pdf') || !fileName || typeof bytes?.byteLength !== 'number') return { ok: false, offline: false };
        return { ok: true, bytes, fileName };
      },
    },
  };
}

import type { ApiClient } from '@/api/client';
import type { BatchAnswer, SyncApi } from '@/core/sync/types';
import { isSessionOver, read } from './http';

/** Rota 64: `POST /v1/sync/batch`. */
export function createSyncApi(client: ApiClient): SyncApi {
  return {
    async postBatch(body): Promise<BatchAnswer> {
      const answer = await read(() => client.POST('/v1/sync/batch', { body }));
      if (answer.status === 'network' || answer.status === 'foreign') return { status: 'network' };
      const { status } = answer;
      if (status === 200 && Array.isArray(answer.data?.results)) return { status: 200, results: answer.data.results };
      if (status === 401) return isSessionOver(answer) ? { status: 401 } : { status: 'network' };
      if (status === 403) return { status: 403 };
      if (status === 413) return { status: 413 };
      if (status === 422) return { status: 422 };
      if (status === 429) return { status: 429, retryAfterSec: answer.retryAfterSec ?? 60 };
      if (status === 400) return { status: 'bad-request' };
      if (status >= 500) return { status: 'server' };
      // 200 sem resultados, ou outro status: a resposta não é da API. O lote fica na fila, sem contar tentativa.
      return { status: 'network' };
    },
  };
}

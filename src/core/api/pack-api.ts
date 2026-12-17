import type { ApiClient } from '@/api/client';
import type { OfflinePack, PackAnswer, PackApi } from '@/core/sync/types';
import { isSessionOver, read } from './http';

/** Rota 63: `GET /v1/athletes/me/offline-pack`, com `If-None-Match`. */
export function createPackApi(client: ApiClient): PackApi {
  return {
    async getPack(etag): Promise<PackAnswer> {
      const headers = etag === null ? undefined : { 'If-None-Match': etag };
      const answer = await read(() => client.GET('/v1/athletes/me/offline-pack', { params: { header: headers } }));
      if (answer.status === 'network') return { status: 'network' };
      if (answer.status === 'foreign') return { status: 'error' };
      if (answer.status === 304) return { status: 304 };
      if (answer.status === 401 && isSessionOver(answer)) return { status: 401 };
      const pack = answer.data as OfflinePack | undefined;
      if (answer.status !== 200 || pack?.schemaVersion !== 1) return { status: 'error' };
      return { status: 200, etag: answer.headers.get('ETag'), pack };
    },
  };
}

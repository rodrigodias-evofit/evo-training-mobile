import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { read } from './http';

export type PdfStatus = components['schemas']['PdfMeta']['status'];
export type PdfMetaAnswer = { status: PdfStatus } | { status: 'network' } | { status: 'error' };
export type PdfFileAnswer = { ok: true; bytes: ArrayBuffer; fileName: string } | { ok: false; offline: boolean };

export interface PdfApi {
  /** `GET /v1/week-versions/:id/pdf?meta=1`. */
  meta(versionId: string): Promise<PdfMetaAnswer>;
  /** `GET /v1/week-versions/:id/pdf`. */
  file(versionId: string): Promise<PdfFileAnswer>;
}

const NAME = /filename="?([A-Za-z0-9_]{1,80}\.pdf)"?/;

/** O nome vem do `Content-Disposition`; só letras, números e sublinhado, como no contrato. */
export const fileNameOf = (disposition: string | null): string | null => (disposition ? NAME.exec(disposition)?.[1] ?? null : null);

export function createPdfApi(client: ApiClient): PdfApi {
  const path = (versionId: string) => ({ path: { versionId } });
  return {
    async meta(versionId) {
      const answer = await read(() => client.GET('/v1/week-versions/{versionId}/pdf', { params: { ...path(versionId), query: { meta: '1' } } }));
      if (answer.status === 'network') return { status: 'network' };
      const data = answer.status === 200 ? (answer.data as { status?: unknown } | undefined) : undefined;
      return typeof data?.status === 'string' ? { status: data.status as PdfStatus } : { status: 'error' };
    },
    async file(versionId) {
      const answer = await read(() => client.GET('/v1/week-versions/{versionId}/pdf', { params: path(versionId), parseAs: 'arrayBuffer' }));
      if (answer.status === 'network') return { ok: false, offline: true };
      if (answer.status === 'foreign' || answer.status !== 200) return { ok: false, offline: false };
      const type = answer.headers.get('Content-Type') ?? '';
      const fileName = fileNameOf(answer.headers.get('Content-Disposition'));
      const bytes = answer.data as ArrayBuffer | undefined;
      // Bytes de uma resposta de erro nunca viram PDF.
      if (!type.startsWith('application/pdf') || !fileName || typeof bytes?.byteLength !== 'number') return { ok: false, offline: false };
      return { ok: true, bytes, fileName };
    },
  };
}

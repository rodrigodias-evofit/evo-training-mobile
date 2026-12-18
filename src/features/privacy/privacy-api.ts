import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { call, type Answer } from '@/components/request';
import type { LocalStore } from '@/core/db/local-store';
import { newId } from '@/core/id';

export type ExportItem = components['schemas']['ExportDto'];
export type AccessEvent = components['schemas']['AccessEventDto'];
export type AccessPage = components['schemas']['AccessHistoryPage'];
export type PrivacyNotice = components['schemas']['NoticeDto'];
export type MeResponse = components['schemas']['MeResponse'];
export type MeChange = components['schemas']['UpdateMeRequest'];

/** Tamanho da página do histórico de acesso (rota 102). */
export const ACCESS_PAGE_SIZE = 20;

/**
 * Rotas 8 e 97 a 103. Cada função devolve a resposta e não guarda nada.
 * A senha só passa pelo corpo do pedido; o link da cópia só passa pelo valor devolvido.
 */
export function privacyApi(client: ApiClient) {
  return {
    /** Rota 98: as 10 últimas cópias, da mais nova para a mais antiga. */
    listExports: () => call(client.GET('/v1/me/exports'), 200),
    /** Rota 97. Cada toque leva uma `Idempotency-Key` nova. */
    requestExport: (key = newId()) =>
      call(client.POST('/v1/me/exports', { params: { header: { 'Idempotency-Key': key } }, body: {} }), 202),
    /** Rota 99: confere a senha e devolve o caminho assinado da rota 100, que vale 300 segundos. */
    exportLink: (exportId: string, password: string) =>
      call(client.POST('/v1/me/exports/{exportId}/link', { params: { path: { exportId } }, body: { password } }), 200),
    /** Rota 101: confere a senha e fecha a conta. A resposta é 202. */
    requestDeletion: (password: string, key = newId()) =>
      call(client.POST('/v1/me/deletion', { params: { header: { 'Idempotency-Key': key } }, body: { password } }), 202),
    /** Rota 102, uma página. */
    accessHistory: (cursor: string | null): Promise<Answer<AccessPage>> =>
      call(client.GET('/v1/me/access-history', { params: { query: cursor ? { limit: ACCESS_PAGE_SIZE, cursor } : { limit: ACCESS_PAGE_SIZE } } }), 200),
    /** Rota 103, pública. */
    notice: () => call(client.GET('/v1/privacy/notice'), 200),
    /** Rota 8. */
    updateMe: (change: MeChange) => call(client.PATCH('/v1/me', { body: change }), 200),
  };
}

export type PrivacyApi = ReturnType<typeof privacyApi>;

/** Chave `kv` da última cópia do aviso. A saída da conta e o apagamento apagam o banco local, e com ele esta chave. */
export const NOTICE_KEY = 'privacy.notice.last';

const isNotice = (value: unknown): value is PrivacyNotice => {
  const notice = value as PrivacyNotice | null;
  return typeof notice?.version === 'string' && Array.isArray(notice.sections) && Array.isArray(notice.consents) && typeof notice.contact?.email === 'string';
};

/** Última cópia guardada do aviso. Nula quando o aparelho nunca leu o aviso. */
export async function readSavedNotice(store: LocalStore): Promise<PrivacyNotice | null> {
  try {
    const text = await store.get(NOTICE_KEY);
    const value: unknown = text === null ? null : JSON.parse(text);
    return isNotice(value) ? value : null;
  } catch {
    return null;
  }
}

export const saveNotice = (store: LocalStore, notice: PrivacyNotice) =>
  store.transaction(() => store.put(NOTICE_KEY, JSON.stringify(notice)));

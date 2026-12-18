import type { Refusal } from '@/components/request';
import { refusalText } from '@/components/request';
import { formatDecimal } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import type { ExportItem } from './privacy-api';

const t = messages.privacy;

/** Os quatro estados que a tela mostra. `queued` e `running` são "Em preparo"; `expired` e `deleted` são "Expirado". */
export type ExportView = 'preparing' | 'ready' | 'failed' | 'expired';

export function viewOf(status: ExportItem['status']): ExportView {
  if (status === 'queued' || status === 'running') return 'preparing';
  if (status === 'ready' || status === 'failed') return status;
  return 'expired';
}

/** Pedir uma cópia: precisa de internet e de nenhuma outra em preparo. Devolve o motivo quando o botão fica desligado. */
export function requestBlock(online: boolean, items: readonly ExportItem[]): string | null {
  if (!online) return t.offlineReason(t.export.offline);
  return items.some(({ status }) => viewOf(status) === 'preparing') ? t.export.preparing : null;
}

/** Linhas que explicam uma cópia que falhou. Em `EXPORT_TOO_LARGE`, o e-mail do contato de privacidade, quando conhecido. */
export function failureLines(code: string | null, contactEmail: string | null): string[] {
  if (code === 'EXPORT_TOO_LARGE') return contactEmail ? [t.export.tooLarge, t.export.contact(contactEmail)] : [t.export.tooLarge];
  if (code === 'ACCOUNT_ERASING') return [t.export.erasing];
  return [t.export.failedOther];
}

/** Rota 97 recusada. */
export function requestFailureText(refusal: Refusal): string {
  if (refusal.status === 409) return t.export.preparing;
  if (refusal.status === 429) return t.export.dailyLimit;
  return refusalText(refusal, t.export.offline);
}

/** Rota 99 recusada. `reload`: a lista mudou no servidor e precisa ser lida de novo. */
export function linkFailure(refusal: Refusal): { text: string; reload: boolean } {
  if (refusal.status === 422 && refusal.code === 'PASSWORD_INVALID') return { text: t.passwordWrong, reload: false };
  if (refusal.status === 429) return { text: t.tooMany, reload: false };
  if (refusal.status === 409) return { text: t.export.notReady, reload: true };
  if (refusal.status === 404 || refusal.status === 410) return { text: t.export.gone, reload: true };
  return { text: refusalText(refusal, t.export.offline), reload: false };
}

const LINK = /^\/v1\/me\/exports\/[0-9a-f-]{36}\/download\?exp=[0-9]{1,12}&u=[0-9a-f-]{36}\.[0-9a-f-]{36}&sig=[0-9a-f]{64}$/;

/** Endereço completo do link da rota 100. Nulo quando a resposta não tem o formato do contrato: o aparelho não abre outro endereço. */
export function absoluteLink(baseUrl: string, path: string): string | null {
  return LINK.test(path) ? `${baseUrl.replace(/\/+$/, '')}${path}` : null;
}

/** Tamanho em MB com uma casa, como "12,4". */
export const megabytes = (bytes: number) => formatDecimal(bytes / 1_000_000, 1);

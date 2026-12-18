import type { Answer, Refusal } from '@/components/request';
import { refusalText } from '@/components/request';
import type { LocalStore } from '@/core/db/local-store';
import { messages } from '@/core/i18n/messages.pt-BR';
import { listDead } from '@/core/sync/outbox';

const t = messages.privacy;

/** Registros deste aparelho que a API ainda não recebeu: os pendentes e os de "precisa de atenção". */
export async function countUnsent(store: LocalStore): Promise<number> {
  return (await store.outbox.count()) + (await listDead(store)).length;
}

/** O que falta para pedir o apagamento. Nulo quando o pedido pode sair. A senha é conferida pela API. */
export function eraseBlock(d: { online: boolean; password: string; understood: boolean }): string | null {
  if (!d.online) return t.offlineReason(t.erase.offline);
  if (!d.password) return t.passwordRequired;
  if (!d.understood) return t.erase.understandRequired;
  return null;
}

/** Rota 101 recusada. Nada foi apagado, nem no servidor nem no aparelho. */
export function eraseFailureText(refusal: Refusal): string {
  if (refusal.status === 422 && refusal.code === 'PASSWORD_INVALID') return t.passwordWrong;
  if (refusal.status === 400) return t.passwordRequired;
  if (refusal.status === 429) return t.tooMany;
  if (refusal.status === 409) return t.erase.open;
  if (refusal.failure === 'offline') return `${messages.state.offline} ${t.erase.nothingErased}`;
  return refusalText(refusal, t.erase.offline);
}

export interface EraseFlowDeps {
  store: LocalStore;
  /** Nulo quando o envio não está ligado. */
  engine: { stop(): Promise<void> } | null;
  /** Liga o envio de novo. */
  restart?: () => void;
  /** Rota 101. */
  send: (password: string) => Promise<Answer<unknown>>;
  /** Depois do 202: apaga o banco local, a fila, os arquivos e a sessão (`wipeLocal`). */
  wipe: () => Promise<void>;
}

/** O apagamento pronto para a tela: conferir o que não foi enviado, pedir, ficar. */
export interface EraseFlow {
  /** Para o envio (nenhum pedido sai com o token que vai cair) e conta o que não foi enviado. */
  check: () => Promise<number>;
  /** Pede o apagamento. Devolve nulo depois do 202 e da limpeza; senão, o texto da recusa, e o envio volta. */
  erase: (password: string) => Promise<string | null>;
  /** "Não apagar": o envio volta a funcionar. */
  stay: () => void;
}

export function createEraseFlow(d: EraseFlowDeps): EraseFlow {
  const stay = () => d.restart?.();
  return {
    check: async () => {
      await d.engine?.stop().catch(() => undefined);
      return countUnsent(d.store);
    },
    erase: async (password) => {
      const answer = await d.send(password);
      if (!answer.ok) {
        stay();
        return eraseFailureText(answer.refusal);
      }
      await d.wipe();
      return null;
    },
    stay,
  };
}

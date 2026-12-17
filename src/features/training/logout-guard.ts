import type { LocalStore } from '@/core/db/local-store';
import type { SyncEngine } from '@/core/sync/engine';
import { listDead } from '@/core/sync/outbox';
import { messages } from '@/core/i18n/messages.pt-BR';

/**
 * Antes de sair da conta: para o motor (espera o envio em curso e cancela os temporizadores),
 * tenta enviar uma última vez e conta o que sobrou. Só depois disso `wipe()` é seguro (achado 19).
 */
export async function prepareLogout(d: { engine: Pick<SyncEngine, 'stop' | 'flushOnce'> | null; store: LocalStore }): Promise<{ pending: number; dead: number }> {
  if (d.engine) {
    await d.engine.stop();
    await d.engine.flushOnce({ force: true });
  }
  return { pending: await d.store.outbox.count(), dead: (await listDead(d.store)).length };
}

/** A pergunta da saída. Nulo quando não há o que perder: a tela sai direto. */
export function logoutQuestion({ pending, dead }: { pending: number; dead: number }): string | null {
  const n = pending + dead;
  return n > 0 ? messages.training.logout.question(n) : null;
}

/** "Sair mesmo assim", ou saída sem pendência: apaga o banco local e o token. Só roda depois de `prepareLogout`. */
export async function confirmLogout(d: { store: LocalStore; vault: { clear(): Promise<void> } }) {
  await d.store.wipe();
  await d.vault.clear();
}

/** A decisão da entrada mora no `AuthService`, que abre os bancos. Fica aqui para quem já importava daqui. */
export { ownerOnLogin } from '@/core/sync/store-factory';

/** A saída da conta pronta para uma tela: perguntar, sair ou ficar. */
export interface LeaveFlow {
  /** Para o envio, tenta enviar uma última vez e devolve a pergunta, ou nulo quando não há o que perder. */
  check: () => Promise<string | null>;
  /** "Sair mesmo assim", ou saída sem pendência: apaga o banco local e sai da conta (o token sai do aparelho). */
  leave: () => Promise<void>;
  /** "Ficar": o envio volta a funcionar. */
  stay: () => void;
}

export function createLeaveFlow(d: {
  store: LocalStore;
  /** Nulo quando o envio não está ligado (por exemplo, na tela de termos). */
  engine: Pick<SyncEngine, 'stop' | 'flushOnce'> | null;
  /** Sai da conta: apaga o token do aparelho e avisa a API. */
  signOut: () => Promise<void>;
  restart?: () => void;
}): LeaveFlow {
  return {
    check: async () => logoutQuestion(await prepareLogout({ engine: d.engine, store: d.store })),
    leave: () => confirmLogout({ store: d.store, vault: { clear: d.signOut } }),
    stay: () => d.restart?.(),
  };
}

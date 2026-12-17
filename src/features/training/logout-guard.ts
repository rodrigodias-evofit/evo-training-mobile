import type { LocalStore } from '@/core/db/local-store';
import type { SyncEngine } from '@/core/sync/engine';
import { listDead, SYNC_KEYS } from '@/core/sync/outbox';
import { messages } from '@/core/i18n/messages.pt-BR';

/**
 * Antes de sair da conta: para o motor (espera o envio em curso e cancela os temporizadores),
 * tenta enviar uma última vez e conta o que sobrou. Só depois disso `wipe()` é seguro (achado 19).
 */
export async function prepareLogout(d: { engine: Pick<SyncEngine, 'stop' | 'flushOnce'>; store: LocalStore }): Promise<{ pending: number; dead: number }> {
  await d.engine.stop();
  await d.engine.flushOnce({ force: true });
  return { pending: await d.store.outbox.count(), dead: (await listDead(d.store)).length };
}

/** A pergunta da saída. Nulo quando não há o que perder: a tela sai direto. */
export function logoutQuestion({ pending, dead }: { pending: number; dead: number }): string | null {
  const n = pending + dead;
  return n > 0 ? messages.training.logout.question(n) : null;
}

/** "Sair mesmo assim": apaga o banco local e o token. Só roda depois de `prepareLogout`. */
export async function confirmLogout(d: { store: LocalStore; vault: { clear(): Promise<void> } }) {
  await d.store.wipe();
  await d.vault.clear();
}

/**
 * Entrada de um usuário num aparelho com registros. `same`: o mesmo dono, o envio continua.
 * `other`: há registros de outra conta; a tela pergunta antes de `wipe()`. `empty`: o banco não tem dono.
 */
export async function ownerOnLogin(store: LocalStore, userId: string): Promise<'same' | 'other' | 'empty'> {
  const owner = await store.get(SYNC_KEYS.owner);
  if (owner === null) return 'empty';
  return owner === userId ? 'same' : 'other';
}

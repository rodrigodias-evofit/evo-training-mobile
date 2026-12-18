import { useSyncExternalStore } from 'react';
import type { LocalStore } from '@/core/db/local-store';

const ignore = () => undefined;

export interface WipeLocalDeps {
  /** O motor de envio. Ele para antes da limpeza: nenhum registro sai depois do pedido de apagamento. */
  engine: { stop(): Promise<void> } | null;
  store: LocalStore;
  /** Sai da conta: apaga o registro da sessão e o token e fecha o banco (`AuthService.logout`). */
  signOut: () => Promise<void>;
  /** Apaga os arquivos que o aplicativo deixou na pasta de cache: o PDF da semana e as fotos reduzidas (`clearCachedFiles`). */
  clearFiles?: () => Promise<void>;
}

/**
 * Depois do `202` da rota 101 (HIST-ET-027): a conta está fechada no servidor. O aparelho apaga o banco local
 * (tabelas `kv`, `rows` e `outbox`, com a cópia do usuário, o pacote, os rascunhos e a fila de envio), os arquivos
 * baixados e a sessão, e o aplicativo volta ao login com "Pedido de apagamento recebido.".
 * Devolve `false` quando o banco recusou a limpeza duas vezes; a sessão sai do aparelho mesmo assim.
 */
export async function wipeLocal(d: WipeLocalDeps): Promise<boolean> {
  await d.engine?.stop().catch(ignore);
  const wipe = () => d.store.wipe().then(() => true, () => false);
  const wiped = (await wipe()) || (await wipe());
  await d.clearFiles?.().catch(ignore);
  erasureNotice.show();
  await d.signOut();
  return wiped;
}

// O aviso "Pedido de apagamento recebido." da tela de login. Fica só na memória: nada sobre o apagamento fica no aparelho.
let shown = false;
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

export const erasureNotice = {
  get: () => shown,
  show: () => {
    shown = true;
    notify();
  },
  /** A próxima entrada na conta tira o aviso. */
  clear: () => {
    if (!shown) return;
    shown = false;
    notify();
  },
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

/** Verdadeiro depois de `wipeLocal`, até a próxima entrada na conta. */
export const useErasureNotice = () => useSyncExternalStore(erasureNotice.subscribe, erasureNotice.get, erasureNotice.get);

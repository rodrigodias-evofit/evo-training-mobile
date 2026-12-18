import { AppState, Platform } from 'react-native';

/** Intervalos do disparo do envio. */
export const DEBOUNCE_MS = 1_000;
export const PING_EVERY_MS = 15_000;
export const FLUSH_EVERY_MS = 60_000;

export interface SyncLoopDeps {
  /** Agenda com o temporizador do motor: `engine.stop()` cancela tudo. */
  schedule: (fn: () => void, ms: number) => void;
  hasPending: () => Promise<boolean>;
  /** `GET /healthz`. Verdadeiro quando a API respondeu. */
  ping: () => Promise<boolean>;
  flush: (force: boolean) => void;
  /** Volta ao primeiro plano: baixa o pacote de novo e envia. */
  onForeground: () => void;
  /** `event`: aviso `online`/`offline` do navegador. `ping`: resposta do `GET /healthz`, só quando nenhum aviso chegou durante a consulta. */
  onNetwork: (online: boolean, from: 'event' | 'ping') => void;
}

/**
 * Dispara o envio sem biblioteca de rede: ao voltar para o primeiro plano, quando o navegador avisa que a internet voltou,
 * a cada 15 s (consulta à API) e a cada 60 s enquanto houver pendência. Devolve a função que desliga os avisos.
 */
export function startSyncLoop(d: SyncLoopDeps): () => void {
  let ticks = 0;
  // Conta os avisos do navegador. Uma consulta feita com rede e respondida depois do aviso `offline` não desfaz o aviso.
  let events = 0;
  const tick = async () => {
    ticks += 1;
    try {
      if (await d.hasPending()) {
        const seen = events;
        const online = await d.ping();
        if (seen === events) d.onNetwork(online, 'ping');
        if (online) d.flush(false);
        else if (ticks % (FLUSH_EVERY_MS / PING_EVERY_MS) === 0) d.flush(false);
      }
    } catch {
      // O banco pode ter fechado na saída da conta. O próximo ciclo tenta de novo.
    }
    d.schedule(() => void tick(), PING_EVERY_MS);
  };
  d.schedule(() => void tick(), PING_EVERY_MS);

  const app = AppState.addEventListener('change', (status) => {
    if (status === 'active') d.onForeground();
  });
  const web = Platform.OS === 'web' && typeof window !== 'undefined';
  const online = () => {
    events += 1;
    d.onNetwork(true, 'event');
    d.flush(true);
  };
  const offline = () => {
    events += 1;
    d.onNetwork(false, 'event');
  };
  if (web) {
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
  }
  return () => {
    app?.remove();
    if (web) {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    }
  };
}

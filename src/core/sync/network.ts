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
  onNetwork: (online: boolean) => void;
}

/**
 * Dispara o envio sem biblioteca de rede: ao voltar para o primeiro plano, quando o navegador avisa que a internet voltou,
 * a cada 15 s (consulta à API) e a cada 60 s enquanto houver pendência. Devolve a função que desliga os avisos.
 */
export function startSyncLoop(d: SyncLoopDeps): () => void {
  let ticks = 0;
  const tick = async () => {
    ticks += 1;
    try {
      if (await d.hasPending()) {
        const online = await d.ping();
        d.onNetwork(online);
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
    d.onNetwork(true);
    d.flush(true);
  };
  const offline = () => d.onNetwork(false);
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

import { newId } from '@/core/id';
import type { SyncEngine } from '@/core/sync/engine';
import type { OfflinePack, PainAlertData } from '@/core/sync/types';

/** Texto de segurança (L-4). A tela mostra este texto sempre, antes de qualquer outra coisa. */
export const PAIN_SAFETY_TEXT = 'Pare o exercício e fale direto com o seu treinador. Se a dor continuar, procure atendimento de saúde.';

/**
 * "Senti dor". Sem a autorização `health` concedida no texto vigente, nada vai para o banco local nem para a fila.
 * `stale` (texto antigo), `revoked`, `declined` e `none` contam como não concedida (L-41).
 */
export async function reportPain(
  d: { engine: Pick<SyncEngine, 'record'>; pack: Pick<OfflinePack, 'consents'> | null; newId?: () => string },
  i: { sessionId: string; exerciseId: string; note: string | null },
): Promise<{ stored: boolean; message: string }> {
  if (d.pack?.consents.health !== 'granted') return { stored: false, message: PAIN_SAFETY_TEXT };
  const data: PainAlertData = { sessionId: i.sessionId, exerciseId: i.exerciseId, note: i.note };
  await d.engine.record('pain_alert', (d.newId ?? newId)(), data, false);
  return { stored: true, message: PAIN_SAFETY_TEXT };
}

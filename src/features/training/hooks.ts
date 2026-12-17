import { useMemo } from 'react';
import { newId } from '@/core/id';
import { useSync, type SyncValue } from '@/core/sync/sync-provider';
import { createRecorder, type Recorder } from './recorder';
import { useWeek } from './week-view/week-provider';

export interface Training {
  sync: SyncValue;
  recorder: Recorder;
}

/** O envio e o gravador do treino. Nulo enquanto o banco local não ficou pronto (leva milissegundos). */
export function useTraining(): Training | null {
  const sync = useSync();
  const record = sync?.record;
  const store = sync?.store;
  const deviceId = sync?.deviceId;
  // O gravador usa o `record` do provedor, que agenda o envio 1 s depois de cada gravação. Ele só muda quando o aluno troca.
  const recorder = useMemo(
    () => (record && store && deviceId ? createRecorder({ engine: { record }, store, now: Date.now, newId: () => newId(), deviceId }) : null),
    [record, store, deviceId],
  );
  return useMemo(() => (sync && recorder ? { sync, recorder } : null), [sync, recorder]);
}

/** Versão publicada da semana atual ou da próxima, quando a tela já tem a semana. */
export function useWeekVersion(which: 'current' | 'next'): string | null {
  const { state } = useWeek();
  return state.status === 'ready' ? state.data[which]?.versionId ?? null : null;
}

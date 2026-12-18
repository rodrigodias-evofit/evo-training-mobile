import { newId as makeId } from '@/core/id';
import type { SyncEngine } from '@/core/sync/engine';
import type { OfflinePack } from '@/core/sync/types';
import { MEASUREMENT, measurementsAllowed, syncDataOf, type LocalMeasurement, type MeasurementData } from './measurement-store';

export type RecordResult = { stored: true; id: string } | { stored: false; reason: 'consent' };

export interface MeasurementRecorderDeps {
  engine: Pick<SyncEngine, 'record'>;
  /** O pacote guardado agora. Sem `health_diary: 'granted'`, nada vai para o banco local nem para a fila. */
  pack: () => Pick<OfflinePack, 'consents'> | null;
  newId?: () => string;
}

/**
 * Grava a medida com `engine.record('measurement', ...)` (HIST-ET-019): a linha local e o item da fila na mesma transação,
 * sem rede. A primeira gravação tem `rev` 1. Editar usa o mesmo id e o motor sobe a `rev`. Apagar manda `deleted: true` com a
 * `rev` seguinte.
 */
export function createMeasurementRecorder(d: MeasurementRecorderDeps) {
  return {
    async save(id: string | null, data: MeasurementData): Promise<RecordResult> {
      if (!measurementsAllowed(d.pack())) return { stored: false, reason: 'consent' };
      const measurementId = id ?? (d.newId ?? makeId)();
      await d.engine.record(MEASUREMENT, measurementId, syncDataOf(data), false);
      return { stored: true, id: measurementId };
    },
    async remove(m: LocalMeasurement): Promise<RecordResult> {
      if (!measurementsAllowed(d.pack())) return { stored: false, reason: 'consent' };
      await d.engine.record(MEASUREMENT, m.id, syncDataOf(m), true);
      return { stored: true, id: m.id };
    },
  };
}
export type MeasurementRecorder = ReturnType<typeof createMeasurementRecorder>;

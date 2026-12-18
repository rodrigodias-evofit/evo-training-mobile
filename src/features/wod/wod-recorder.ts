import type { LocalStore } from '@/core/db/local-store';
import type { SyncEngine } from '@/core/sync/engine';
import { dropDeadNotes } from '@/core/sync/outbox';
import type { ResultValue, WodResultData } from './result-parse';
import { WOD_RESULT, type ResultView, type Shown } from './wod-store';

export interface WodRecorderDeps {
  /** O motor, ou o `record` do provedor, que também agenda o envio. */
  engine: Pick<SyncEngine, 'record'>;
  store: LocalStore;
  now: () => number;
  newId: () => string;
}

type Conflict = NonNullable<ResultView['conflict']>;

/**
 * Todo resultado de WOD passa por `engine.record('wod_result', ...)`, como o treino (HIST-ET-019):
 * a linha local e o item da fila entram na mesma transação, sem rede. O motor junta as operações do mesmo id.
 */
export function createWodRecorder(d: WodRecorderDeps) {
  /**
   * Põe no aparelho o resultado que só o servidor tinha, com a `rev` do servidor e sem item na fila.
   * A gravação seguinte do mesmo id sai com a `rev` do servidor + 1.
   */
  const adopt = (id: string, rev: number, data: WodResultData) =>
    d.store.transaction(async () => {
      const row = (await d.store.getRows<WodResultData>(WOD_RESULT)).find((one) => one.id === id);
      if (!row || row.rev < rev) await d.store.putRow(WOD_RESULT, id, rev, data);
    });
  const dataOf = (wodId: string, value: ResultValue, performedAt: string): WodResultData => ({ wodId, ...value, performedAt });

  return {
    /** Sem resultado: id novo e `rev` 1. Com resultado: o mesmo id e `rev` + 1. `performedAt` é a hora do aparelho no primeiro registro. */
    async save(wodId: string, value: ResultValue, current: Shown | null): Promise<string> {
      if (!current) {
        const id = d.newId();
        await d.engine.record(WOD_RESULT, id, dataOf(wodId, value, new Date(d.now()).toISOString()));
        return id;
      }
      if (current.source === 'server') await adopt(current.id, current.rev, dataOf(wodId, current.value, current.performedAt));
      await d.engine.record(WOD_RESULT, current.id, dataOf(wodId, value, current.performedAt));
      return current.id;
    },

    /** Apagar grava `deleted: true` com `rev` + 1. */
    async remove(wodId: string, current: Shown): Promise<void> {
      const data = dataOf(wodId, current.value, current.performedAt);
      if (current.source === 'server') await adopt(current.id, current.rev, data);
      await d.engine.record(WOD_RESULT, current.id, data, true);
    },

    /** `DUPLICATE_RESULT`, "Manter o do servidor": a linha deste aparelho sai, e a nota de "precisa de atenção" também. */
    keepServer: (conflict: Conflict) =>
      d.store.transaction(async () => {
        await d.store.delRow(WOD_RESULT, conflict.local.id);
        await dropDeadNotes(d.store, [conflict.seq]);
      }),

    /**
     * `DUPLICATE_RESULT`, "Usar o meu": o valor deste aparelho vira edição do id do servidor, com a `rev` do servidor + 1.
     * A linha antiga só sai depois que a edição entrou na fila: em nenhum momento o valor do aluno some.
     */
    async useMine(conflict: Conflict): Promise<string> {
      const { server, local } = conflict;
      if (!server) throw new Error('SERVER_RESULT_UNKNOWN');
      await adopt(server.id, server.rev, local.data);
      await d.engine.record(WOD_RESULT, server.id, local.data);
      await d.store.transaction(async () => {
        await d.store.delRow(WOD_RESULT, local.id);
        await dropDeadNotes(d.store, [conflict.seq]);
      });
      return server.id;
    },
  };
}

export type WodRecorder = ReturnType<typeof createWodRecorder>;

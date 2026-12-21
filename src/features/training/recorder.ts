import type { LocalStore } from '@/core/db/local-store';
import type { SyncEngine } from '@/core/sync/engine';
import type { SessionData, SetData } from '@/core/sync/types';

export interface RecorderDeps {
  /** O motor, ou o `record` do provedor, que também agenda o envio. */
  engine: Pick<SyncEngine, 'record'>;
  store: LocalStore;
  now: () => number;
  newId: () => string;
  deviceId: string;
}

export interface SetInput {
  sessionId: string;
  weekItemId: string | null;
  exerciseId: string;
  setNo: number;
  loadKg: number | null;
  reps: number | null;
  rpe: number | null;
  done: boolean;
}

export type LocalSet = { id: string; rev: number; data: SetData };
export type LocalSession = { id: string; rev: number; data: SessionData };

export const sessionRows = (store: LocalStore) => store.getRows<SessionData>('session');
export const setRows = (store: LocalStore) => store.getRows<SetData>('set');

/** Sessão aberta (sem `finishedAt`) deste dia nesta versão da semana. */
export async function openSession(store: LocalStore, weekVersionId: string, dayIndex: number): Promise<LocalSession | null> {
  return (await sessionRows(store)).find(({ data }) => data.weekVersionId === weekVersionId && data.dayIndex === dayIndex && data.finishedAt === null) ?? null;
}

/** Séries salvas da sessão. */
export async function setsOf(store: LocalStore, sessionId: string): Promise<LocalSet[]> {
  return (await setRows(store)).filter(({ data }) => data.sessionId === sessionId);
}

/** A sessão tem ao menos uma série salva (RF-5.4, L-52). */
export const sessionHasSets = async (store: LocalStore, sessionId: string) => (await setsOf(store, sessionId)).length > 0;

/** Uma sessão sem atividade fica no aparelho. O motor envia a sessão junto com o primeiro registro. */
export function createRecorder(d: RecorderDeps) {
  const iso = () => new Date(d.now()).toISOString();
  return {
    /** Retoma a sessão aberta do mesmo dia, em vez de criar outra. */
    async startSession(dayIndex: number, weekVersionId: string): Promise<string> {
      // A consulta e a criação são atômicas, inclusive se duas telas abrirem ao mesmo tempo.
      return d.store.transaction(async () => {
        const open = await openSession(d.store, weekVersionId, dayIndex);
        if (open) return open.id;
        const id = d.newId();
        const data: SessionData = { weekVersionId, dayIndex, deviceId: d.deviceId, startedAt: iso(), finishedAt: null, effortRpe: null, note: null };
        await d.store.putRow('session', id, 0, data);
        return id;
      });
    },

    /** Reaproveita o id da série com o mesmo (sessão, item, número); senão cria outro. `performedAt` é a hora do aparelho. */
    async saveSet(i: SetInput): Promise<string> {
      const same = (await setsOf(d.store, i.sessionId)).find(({ data }) => data.weekItemId === i.weekItemId && data.setNo === i.setNo);
      const id = same?.id ?? d.newId();
      const data: SetData = { ...i, performedAt: iso() };
      await d.engine.record('set', id, data);
      return id;
    },

    async finishSession(sessionId: string, i: { effortRpe: number | null; note: string | null }): Promise<void> {
      const row = (await sessionRows(d.store)).find(({ id }) => id === sessionId);
      if (!row) throw new Error('SESSION_NOT_FOUND');
      await d.engine.record('session', sessionId, { ...row.data, finishedAt: iso(), effortRpe: i.effortRpe, note: i.note } satisfies SessionData);
    },

    async deleteSet(setId: string): Promise<void> {
      const row = (await setRows(d.store)).find(({ id }) => id === setId);
      if (row) await d.engine.record('set', setId, row.data, true);
    },
  };
}

export type Recorder = ReturnType<typeof createRecorder>;

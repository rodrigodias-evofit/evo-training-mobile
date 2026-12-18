import type { LocalStore } from '@/core/db/local-store';
import { listDead, SYNC_KEYS } from '@/core/sync/outbox';
import type { DeadNote, DeadReason, OfflinePack } from '@/core/sync/types';
import type { ResultValue, WodResultData } from './result-parse';
import type { AthleteWod, AthleteWodResult } from './wod-api';

/** Nome da entidade na sincronização (rota 64) e na tabela `rows` do aparelho. */
export const WOD_RESULT = 'wod_result';

export type LocalResult = { id: string; rev: number; data: WodResultData };

/** O que o aparelho guarda sobre resultados de WOD: as linhas, as notas de "precisa de atenção" e os apagados. */
export interface LocalWods {
  rows: LocalResult[];
  dead: DeadNote[];
  /** `rev` do apagamento local, por id. Só para os ids que o pacote traz como resultado do aluno. */
  tombs: Record<string, number>;
}

export const NO_LOCAL: LocalWods = { rows: [], dead: [], tombs: {} };

/** WOD da seção `wods` do pacote sem internet, do mais novo ao mais velho. Nulo quando o pacote não traz a seção. */
export function packWods(pack: OfflinePack | null): AthleteWod[] | null {
  const wods = (pack as (OfflinePack & { wods?: unknown }) | null)?.wods;
  return Array.isArray(wods) ? newestFirst(wods as AthleteWod[]) : null;
}

export const newestFirst = (wods: AthleteWod[]) => wods.toSorted((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));

/** Lê só o banco local. `serverIds` são os ids de `myResult` que a tela mostra. */
export async function readLocal(store: LocalStore, serverIds: readonly string[]): Promise<LocalWods> {
  const rows = await store.getRows<WodResultData>(WOD_RESULT);
  const dead = (await listDead(store)).filter((note) => note.entity === WOD_RESULT);
  const tombs: Record<string, number> = {};
  for (const id of serverIds) {
    const tomb = await store.get(SYNC_KEYS.tombstone(WOD_RESULT, id));
    if (tomb !== null) tombs[id] = Number(tomb);
  }
  return { rows, dead, tombs };
}

/** O resultado que a tela mostra. `server`: veio do pacote ou da rota 83 e o aparelho ainda não tem linha com ele. */
export interface Shown {
  id: string;
  rev: number;
  value: ResultValue;
  performedAt: string;
  source: 'local' | 'server';
}

export interface ResultView {
  shown: Shown | null;
  /** `DUPLICATE_RESULT`: o valor deste aparelho e o do servidor, lado a lado, até o aluno escolher. */
  conflict: { seq: number; local: LocalResult; server: AthleteWodResult | null } | null;
  /** `VALIDATION`, `PERMISSION` e as outras recusas: "precisa de atenção", com o valor local à vista. */
  attention: { seq: number; reason: DeadReason; local: LocalResult } | null;
}

const valueOf = (v: ResultValue): ResultValue => ({
  scale: v.scale, resultKind: v.resultKind, timeMs: v.timeMs, rounds: v.rounds, extraReps: v.extraReps, loadKg: v.loadKg,
});

export function resultView(wod: Pick<AthleteWod, 'id' | 'myResult'>, local: LocalWods): ResultView {
  const rows = local.rows.filter((row) => row.data.wodId === wod.id);
  const deadOf = new Map(local.dead.map((note) => [note.id, note]));
  const tomb = wod.myResult ? local.tombs[wod.myResult.id] : undefined;
  // Apagado neste aparelho com `rev` igual ou maior: o pacote ainda não sabe, e a tela já não mostra.
  const server = wod.myResult && !(tomb !== undefined && tomb >= wod.myResult.rev) ? wod.myResult : null;

  const duplicate = rows.find((row) => deadOf.get(row.id)?.reason === 'DUPLICATE_RESULT');
  const refused = rows.find((row) => {
    const note = deadOf.get(row.id);
    return note !== undefined && note.reason !== 'DUPLICATE_RESULT';
  });
  const live = rows.filter((row) => !deadOf.has(row.id)).sort((a, b) => b.rev - a.rev);
  const same = server ? live.find((row) => row.id === server.id) : undefined;

  let shown: Shown | null = null;
  const fromLocal = (row: LocalResult): Shown => ({ id: row.id, rev: row.rev, value: valueOf(row.data), performedAt: row.data.performedAt, source: 'local' });
  const fromServer = (one: AthleteWodResult): Shown => ({ id: one.id, rev: one.rev, value: valueOf(one), performedAt: one.performedAt, source: 'server' });
  if (same && server) shown = same.rev >= server.rev ? fromLocal(same) : fromServer(server);
  else if (live[0]) shown = fromLocal(live[0]);
  else if (server) shown = fromServer(server);

  return {
    shown,
    conflict: duplicate
      ? { seq: deadOf.get(duplicate.id)?.seq ?? 0, local: duplicate, server: server && server.id !== duplicate.id ? server : null }
      : null,
    attention: refused ? { seq: deadOf.get(refused.id)?.seq ?? 0, reason: deadOf.get(refused.id)?.reason ?? 'VALIDATION', local: refused } : null,
  };
}

/** O selo "Resultado registrado" da lista. */
export const hasResult = (view: ResultView) => view.shown !== null || view.conflict !== null || view.attention !== null;

import type { OfflinePack, RecentSession, RecentSet } from '@/core/sync/types';

/** O último treino registrado (L-52): a sessão mais recente por `startedAt`. Nulo quando o aluno ainda não treinou. */
export function lastWorkout(pack: Pick<OfflinePack, 'recentSessions'> | null): RecentSession | null {
  const sessions = pack?.recentSessions ?? [];
  return [...sessions].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null;
}

/**
 * Sugestão de carga: a última carga do exercício, escolhida pela série de maior `receivedAt` (hora do servidor).
 * A `performedAt` vem do relógio do aparelho, que pode estar errado, e nunca decide (achado 20).
 */
export function lastLoadFor(pack: Pick<OfflinePack, 'recentSessions'> | null, exerciseId: string): RecentSet | null {
  let best: RecentSet | null = null;
  for (const session of pack?.recentSessions ?? []) {
    for (const set of session.sets) {
      if (set.exerciseId !== exerciseId || set.loadKg === null) continue;
      if (!best || set.receivedAt > best.receivedAt) best = set;
    }
  }
  return best;
}

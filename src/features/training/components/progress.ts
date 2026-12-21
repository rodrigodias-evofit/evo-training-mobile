import { useEffect, useState } from 'react';
import { useSync } from '@/core/sync/sync-provider';
import type { SetData } from '@/core/sync/types';
import { sessionRows, setsOf } from '../recorder';
import type { AthleteItem } from '../week-view/api';

type Saved = Pick<SetData, 'weekItemId' | 'setNo' | 'done'>;

/** O círculo só fecha quando todas as séries previstas deste item estão salvas como feitas. */
export function completedItems(items: AthleteItem[], sets: readonly Saved[]) {
  const done = new Set(sets.filter((set) => set.done).map((set) => `${set.weekItemId}:${set.setNo}`));
  return new Set(items.filter((item) => {
    for (let n = 1; n <= (item.sets ?? 1); n++) {
      if (!done.has(`${item.id}:${n}`)) return false;
    }
    return (item.sets ?? 1) > 0;
  }).map((item) => item.id));
}

/** Apenas leitura. Usa a sessão aberta ou a mais recente do mesmo dia e versão. */
export function useDayProgress(versionId: string, dayIndex: number) {
  const sync = useSync();
  const store = sync?.store;
  const summary = sync?.summary;
  const recent = sync?.pack?.recentSessions;
  const [local, setLocal] = useState<{ key: string; sets: Saved[] }>();
  const key = `${versionId}:${dayIndex}`;
  useEffect(() => {
    if (!store || !versionId) return;
    let alive = true;
    async function read() {
      if (!store) return;
      const sessions = (await sessionRows(store))
        .filter(({ data }) => data.weekVersionId === versionId && data.dayIndex === dayIndex)
        .sort((a, b) => b.data.startedAt.localeCompare(a.data.startedAt));
      // Um rascunho de visualização não substitui o progresso de um treino já realizado.
      const current = sessions.find(({ rev, data }) => rev > 0 && data.finishedAt === null)
        ?? sessions.find(({ rev }) => rev > 0);
      const previous = recent?.filter((s) => s.weekVersionId === versionId && s.dayIndex === dayIndex && (s.finishedAt || s.sets.length > 0))
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
      if (current && (!current.data.finishedAt || !previous || current.data.startedAt >= previous.startedAt)) {
        return (await setsOf(store, current.id)).map(({ data }) => data);
      }
      return previous?.sets ?? [];
    }
    void read().then((sets) => {
      if (alive && sets) setLocal({ key, sets });
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [store, summary, recent, versionId, dayIndex, key]);
  return {
    sets: local?.key === key ? local.sets : [],
    minutes: sync?.pack?.profile.minutesPerSession,
  };
}

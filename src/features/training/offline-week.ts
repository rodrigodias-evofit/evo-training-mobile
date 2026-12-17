import type { LocalStore } from '@/core/db/local-store';
import { loadPack } from '@/core/sync/pack';
import type { OfflinePack } from '@/core/sync/types';
import { dayIndexOn, deviceToday } from './day-of-week';
import type { CurrentWeek, WeekSource } from './week-view/api';

/** Último `today` que a API mandou. É a trava contra relógio atrasado (L-106). */
export const LAST_API_TODAY_KEY = 'week.lastApiToday';

/** A semana montada do pacote, com o dia calculado pelo relógio do aparelho. */
export type DeviceWeek = CurrentWeek & { deviceClock: true };
export const isDeviceDay = (week: CurrentWeek): week is DeviceWeek => (week as Partial<DeviceWeek>).deviceClock === true;

/**
 * A semana sem internet, montada do pacote (rota 63), que não traz `today` (L-109).
 * O dia vem de `dayIndexFor` no fuso da equipe, com a trava: data anterior ao último `today` da API não vale.
 * Se o aluno ficou dias sem internet e a próxima semana já começou, ela vira a atual: o treino não para.
 */
export function weekFromPack(pack: OfflinePack, now: Date, lastApiToday: string | null, copy: CurrentWeek | null): DeviceWeek {
  const timezone = pack.team.timezone;
  const today = deviceToday(now, timezone, lastApiToday);
  const weeks = [pack.weeks.current, pack.weeks.next].filter((week) => week !== null);
  const started = weeks.filter((week) => week.startDate <= today).sort((a, b) => b.startDate.localeCompare(a.startDate));
  const current = started[0] ?? null;
  const next = weeks.filter((week) => week.startDate > today).sort((a, b) => a.startDate.localeCompare(b.startDate))[0] ?? null;
  const republished = copy?.current && current && copy.current.versionId === current.versionId ? copy.republished : false;
  return {
    current, next, republished, today, timezone,
    todayDayIndex: current ? dayIndexOn(current.startDate, today) : null,
    deviceClock: true,
  };
}

/**
 * Troca só a origem dos dados da semana (L-106): com resposta da API, vale a API; sem ela, vale o pacote.
 * As telas da HIST-ET-015 não mudam.
 */
export function withOfflinePack(base: WeekSource, d: { store: LocalStore; userId: string; isCurrentUser: (userId: string) => boolean; now: () => number }): WeekSource {
  const own = <T,>(fn: () => Promise<T>, otherwise: T): Promise<T> =>
    d.store.transaction(async () => (d.isCurrentUser(d.userId) ? fn() : otherwise)).catch(() => otherwise);
  return {
    ...base,
    async saveCopy(week) {
      await base.saveCopy(week);
      await own(() => d.store.put(LAST_API_TODAY_KEY, week.today), undefined);
    },
    async readCopy() {
      const copy = await base.readCopy();
      const local = await own(async () => ({ pack: await loadPack(d.store), last: await d.store.get(LAST_API_TODAY_KEY) }), null);
      if (!local?.pack) return copy;
      return weekFromPack(local.pack, new Date(d.now()), local.last ?? copy?.today ?? null, copy);
    },
  };
}

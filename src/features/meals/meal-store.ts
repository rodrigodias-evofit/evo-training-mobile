import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { read } from '@/core/api/http';
import type { LocalStore, OutboxItem } from '@/core/db/local-store';
import { ALL, listDead, listPhotoNotices, readMap, SYNC_KEYS } from '@/core/sync/outbox';
import { heldByPack } from '@/core/sync/pack';
import type { DeadNote, OfflinePack } from '@/core/sync/types';

/**
 * Refeições guardadas no aparelho (entidade `meal`, HIST-ET-023). A linha local guarda o `data` da sincronização
 * e, quando veio do servidor, se a refeição está confirmada. Nada daqui vai para registro ou console.
 */
export const MEAL = 'meal';
export type MealData = components['schemas']['SyncMealData'];
export type MealKind = MealData['kind'];
export type MealDto = components['schemas']['MealDto'];
export const MEAL_KINDS: readonly MealKind[] = ['breakfast', 'lunch', 'dinner', 'snack', 'other'];

export interface StoredMeal extends MealData {
  /** Só a refeição vinda do servidor pode ser não confirmada. A gravada no aparelho é sempre confirmada. */
  confirmed?: boolean;
}
export interface LocalMeal extends StoredMeal {
  id: string;
  rev: number;
}

/** Fuso da equipe, do pacote. Sem pacote, o de Brasília (RNF-7). */
export const timezoneOf = (pack: Pick<OfflinePack, 'team'> | null) => pack?.team.timezone || 'America/Sao_Paulo';

/** Só `granted` mostra e grava refeição. `stale`, `revoked`, `declined` e `none` não (L-41, L-55). */
export const mealsAllowed = (pack: Pick<OfflinePack, 'consents'> | null) => pack?.consents.health_diary === 'granted';

/** Dia (AAAA-MM-DD) de um instante no fuso da equipe. */
export const dayOf = (iso: string, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

/** Hora (HH:MM) de um instante no fuso da equipe. */
export const timeOf = (iso: string, tz: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

/** Soma dias a uma data sem hora. */
export function shiftDay(day: string, delta: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

/** Diferença, em minutos, entre o relógio do fuso e o UTC naquele instante. */
function offsetMinutes(utcMs: number, tz: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(utcMs)).map(({ type, value }) => [type, value]),
  );
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return Math.round((asUtc - utcMs) / 60_000);
}

/** Dia e hora no fuso da equipe viram instante UTC (ISO). */
export function zonedToIso(day: string, time: string, tz: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wall = Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1, h ?? 0, mi ?? 0);
  let utc = wall - offsetMinutes(wall, tz) * 60_000;
  utc = wall - offsetMinutes(utc, tz) * 60_000; // segunda volta: acerta a troca de horário de verão
  return new Date(utc).toISOString();
}

/** Todas as refeições do aparelho. */
export async function readMeals(store: LocalStore): Promise<LocalMeal[]> {
  return (await store.getRows<StoredMeal>(MEAL)).map(({ id, rev, data }) => ({ ...data, id, rev }));
}

/** Refeições de um dia, da mais cedo para a mais tarde. */
export const mealsOfDay = (meals: LocalMeal[], day: string, tz: string) =>
  meals.filter((meal) => dayOf(meal.eatenAt, tz) === day).sort((a, b) => a.eatenAt.localeCompare(b.eatenAt));

export interface DayTotals {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  confirmedCount: number;
  /** Refeições confirmadas com os quatro valores vazios. */
  withoutValueCount: number;
}

const tenth = (n: number) => Math.round(n * 10) / 10;

/** Resumo do dia, como a rota 85: só refeições confirmadas; valor nulo não soma. */
export function totalsOf(meals: StoredMeal[]): DayTotals {
  const out: DayTotals = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, confirmedCount: 0, withoutValueCount: 0 };
  for (const meal of meals) {
    if (meal.confirmed === false) continue;
    out.confirmedCount += 1;
    if (meal.kcal === null && meal.proteinG === null && meal.carbsG === null && meal.fatG === null) out.withoutValueCount += 1;
    out.kcal += meal.kcal ?? 0;
    out.proteinG = tenth(out.proteinG + (meal.proteinG ?? 0));
    out.carbsG = tenth(out.carbsG + (meal.carbsG ?? 0));
    out.fatG = tenth(out.fatG + (meal.fatG ?? 0));
  }
  return out;
}

/** Só os campos da entidade `meal` (o servidor recusa campo a mais). */
export const syncDataOf = (meal: StoredMeal): MealData => ({
  eatenAt: meal.eatenAt, kind: meal.kind, description: meal.description,
  kcal: meal.kcal, proteinG: meal.proteinG, carbsG: meal.carbsG, fatG: meal.fatG, photoId: meal.photoId,
});

/**
 * Guarda as refeições lidas da rota 84. Só troca a linha que não tem item na fila e quando a `rev` do servidor é maior.
 * Um registro apagado no aparelho (lápide com `rev` igual ou maior) não volta.
 */
export async function mergeServerMeals(store: LocalStore, items: MealDto[]): Promise<number> {
  return store.transaction(async () => {
    const queued = new Set((await store.outbox.peek(ALL)).filter((item) => item.entity === MEAL).map(({ id }) => id));
    const rows = new Map((await store.getRows<StoredMeal>(MEAL)).map((row) => [row.id, row]));
    let changed = 0;
    for (const item of items) {
      if (queued.has(item.id)) continue;
      const local = rows.get(item.id);
      if (local && local.rev >= item.rev) continue;
      const tomb = await store.get(SYNC_KEYS.tombstone(MEAL, item.id));
      if (tomb !== null && Number(tomb) >= item.rev) continue;
      const data: StoredMeal = { ...syncDataOf(item), confirmed: item.confirmed };
      await store.putRow(MEAL, item.id, item.rev, data);
      changed += 1;
    }
    return changed;
  });
}

export type ServerMeals = { ok: true; items: MealDto[] } | { ok: false; reason: 'offline' | 'consent' | 'forbidden' | 'error' };

/** Rota 84 com `from` e `to`, todas as páginas (até 10 de 100). */
export async function fetchServerMeals(client: ApiClient, from: string, to: string): Promise<ServerMeals> {
  const items: MealDto[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page += 1) {
    const answer = await read(() =>
      client.GET('/v1/athletes/{athleteId}/meals', { params: { path: { athleteId: 'me' }, query: { from, to, limit: 100, ...(cursor ? { cursor } : {}) } } }));
    if (answer.status === 'network') return { ok: false, reason: 'offline' };
    if (answer.status === 'foreign') return { ok: false, reason: 'error' };
    if (answer.status === 403) return { ok: false, reason: answer.code === 'CONSENT_REQUIRED' ? 'consent' : 'forbidden' };
    const data = answer.data as { items?: MealDto[]; nextCursor?: string | null } | undefined;
    if (answer.status !== 200 || !Array.isArray(data?.items)) return { ok: false, reason: 'error' };
    items.push(...data.items);
    if (!data.nextCursor) return { ok: true, items };
    cursor = data.nextCursor;
  }
  return { ok: true, items };
}

export interface MealAttention {
  /** Refeições retidas por falta da autorização (pacote sem `granted` ou recusa do servidor). */
  consentHeld: number;
  /** Refeições em "precisa de atenção". */
  dead: DeadNote[];
  /** Refeições cuja foto o servidor não aceitou (`photoDropped`). */
  photoDropped: Set<string>;
}

/** O que a tela de refeições precisa avisar. Lê só o aparelho. */
export async function mealAttention(store: LocalStore, pack: OfflinePack | null): Promise<MealAttention> {
  const queued = (await store.outbox.peek(ALL)).filter((item) => item.entity === MEAL);
  const held = heldByPack(pack);
  const refused = await readMap<string | null>(store, SYNC_KEYS.consentHeld);
  const isHeld = (item: OutboxItem) => held(item) || refused[String(item.seq)] !== undefined;
  return {
    consentHeld: queued.filter(isHeld).length,
    dead: (await listDead(store)).filter((note) => note.entity === MEAL),
    photoDropped: new Set((await listPhotoNotices(store)).filter((notice) => notice.entity === MEAL).map(({ id }) => id)),
  };
}

import type { AthleteBlock, AthleteDay, AthleteWeek, CurrentWeek } from './api';

/** Um dos 7 dias da semana. Dia que a API não mandou não tem data nem blocos. */
export type PlanDay = Pick<AthleteDay, 'dayIndex' | 'title' | 'blocks'> & { date: string | null };

export const hasWorkout = (day: PlanDay) => day.blocks.length > 0;

export const daysOf = (week: AthleteWeek): PlanDay[] =>
  Array.from({ length: 7 }, (_, i) => i + 1).map((dayIndex) =>
    week.days.find((day) => day.dayIndex === dayIndex) ?? { dayIndex, date: null, title: null, blocks: [] });

/** Blocos na ordem do treino, separados em Parte 1 e Parte 2. */
export function partsOf(day: PlanDay): { part: number; blocks: AthleteBlock[] }[] {
  const blocks = [...day.blocks].sort((a, b) => a.part - b.part || a.position - b.position);
  return [...new Set(blocks.map(({ part }) => part))].map((part) => ({ part, blocks: blocks.filter((block) => block.part === part) }));
}

/** O dia de hoje em `current`. Só a resposta da API decide: o relógio do aparelho não entra aqui. */
export function todayOf({ current, today, todayDayIndex }: CurrentWeek): PlanDay | null {
  const day = current && daysOf(current).find(({ dayIndex }) => dayIndex === todayDayIndex);
  return day ? { ...day, date: day.date ?? today } : null;
}

/** O próximo dia com treino depois de hoje, nesta semana ou na próxima. */
export function nextWorkoutOf({ current, next, todayDayIndex }: CurrentWeek): PlanDay | null {
  const left = current && todayDayIndex !== null ? daysOf(current).filter(({ dayIndex }) => dayIndex > todayDayIndex) : [];
  return [...left, ...(next ? daysOf(next) : [])].find(hasWorkout) ?? null;
}

export const hasPercent = ({ current, next }: CurrentWeek) =>
  [current, next].some((week) => week?.days.some((day) => day.blocks.some((block) => block.items.some((item) => item.loadKind === 'pct_1rm' && item.loadValue !== null))));

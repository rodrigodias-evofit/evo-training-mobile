import type { AthleteBlock, AthleteDay, AthleteItem, AthleteWeek, CurrentWeek } from './api';

// Dados fictícios dos testes. A semana fica em 2030: nenhum dia dela é o dia do relógio de quem testa.
const uuid = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
let last = 0;
const newId = () => uuid((last += 1));

export const item = (change: Partial<AthleteItem> = {}): AthleteItem => ({
  id: newId(), position: 0, exerciseId: uuid(900), exerciseName: 'Agachamento', videoQuery: 'agachamento execucao', sets: 3, reps: 10, perSide: false,
  durationSec: null, distanceM: null, calories: null, loadKind: 'none', loadValue: null, rpe: null, note: null, ...change,
});
export const block = (change: Partial<AthleteBlock> = {}): AthleteBlock => ({
  id: newId(), part: 1, position: 0, kind: 'strength', title: null, format: null, formatParams: {}, description: null, items: [item()], ...change,
});
/** O dia N de uma semana que começa em `start` de janeiro de 2030. */
export const day = (dayIndex: number, change: Partial<AthleteDay> = {}, start = 7): AthleteDay => ({
  dayIndex, date: `2030-01-${String(start + dayIndex - 1).padStart(2, '0')}`, title: `Treino ${dayIndex}`, parts: 1, blocks: [block()], ...change,
});
export const week = (change: Partial<AthleteWeek> = {}): AthleteWeek => ({
  view: 'athlete', versionId: uuid(800), weekId: uuid(700), startDate: '2030-01-07', versionNo: 1, intent: 'progredir',
  publishedAt: '2030-01-06T12:00:00.000Z', deliveredAt: null, changeSummary: null, days: [day(1), day(3), day(5)], ...change,
});
export const currentWeek = (change: Partial<CurrentWeek> = {}): CurrentWeek => ({
  current: week(), next: null, republished: false, today: '2030-01-09', timezone: 'America/Sao_Paulo', todayDayIndex: 3, ...change,
});
export const NO_WEEK = currentWeek({ current: null, todayDayIndex: null });

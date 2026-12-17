// Semana do aluno para a API de mentira (HIST-ET-015). `e2e/contract.spec.ts` confere cada cenário com o contrato.
// As datas ficam em 2030 de propósito: se a tela usar o relógio do aparelho, o selo "Hoje" some e o teste falha.
const id = (n) => `00000000-0000-7000-8000-00000000${String(n).padStart(4, '0')}`;
const dateOf = (startDate, dayIndex) => new Date(Date.parse(startDate) + (dayIndex - 1) * 86_400_000).toISOString().slice(0, 10);

const item = (n, exerciseName, change) => ({
  id: id(3000 + n), position: n % 10, exerciseId: id(200 + (n % 10)), exerciseName, videoQuery: `${exerciseName.toLowerCase()} execucao`,
  sets: null, reps: null, perSide: false, durationSec: null, distanceM: null, calories: null, loadKind: 'none', loadValue: null, rpe: null, note: null,
  ...change,
});
const block = (n, kind, items, change) => ({ id: id(2000 + n), part: 1, position: n % 10, kind, title: null, format: null, formatParams: {}, description: null, items, ...change });

const fullDay = (n) => [
  block(n, 'warmup', [item(n, 'Corrida', { distanceM: 400 }), item(n + 1, 'Prancha', { sets: 3, durationSec: 40, perSide: true })]),
  block(n + 1, 'strength', [
    item(n + 2, 'Agachamento', { exerciseId: id(201), sets: 5, reps: 5, loadKind: 'pct_1rm', loadValue: 75, rpe: 7.5, note: 'Desça devagar e suba com força.' }),
    item(n + 3, 'Remada unilateral com halter e apoio no banco', { sets: 3, reps: 10, perSide: true, loadKind: 'rpe', loadValue: null }),
  ], { title: 'Força do dia', description: 'Descanse 2 minutos entre as séries.' }),
  block(n + 2, 'metcon', [item(n + 4, 'Remo', { calories: 15 }), item(n + 5, 'Arremesso', { reps: 12, loadKind: 'kg', loadValue: 9.07 })],
    { part: 2, format: 'amrap', formatParams: { minutes: 12 } }),
];
const shortDay = (n) => [block(n, 'cooldown', [item(n, 'Caminhada', { durationSec: 1200 })], { format: 'engine', formatParams: { minutes: 20 } })];

function week(seed, startDate, change = {}) {
  const day = (dayIndex, title, blocks, parts = 1) => ({ dayIndex, date: dateOf(startDate, dayIndex), title, parts, blocks });
  return {
    view: 'athlete', versionId: id(seed), weekId: id(seed + 50), startDate, versionNo: 1, intent: 'progredir',
    publishedAt: '2030-01-06T12:00:00.000Z', deliveredAt: null, changeSummary: null,
    days: [day(1, 'Base', shortDay(seed + 10)), day(3, 'Pernas e fôlego', fullDay(seed + 30), 2), day(5, 'Corpo todo', fullDay(seed + 50), 2)],
    ...change,
  };
}

const answer = (today, todayDayIndex, current, change = {}) => ({
  current, next: null, republished: false, today, timezone: 'America/Sao_Paulo', todayDayIndex, ...change,
});
const START = '2030-01-07'; // segunda-feira
const published = () => week(500, START);
const next = () => week(600, '2030-01-14');

const SCENARIOS = {
  published: () => answer('2030-01-09', 3, published(), { next: next() }),
  // O dia virou: a mesma semana, lida dois dias depois.
  'next-day': () => answer('2030-01-11', 5, published(), { next: next() }),
  republished: () => answer('2030-01-09', 3, week(700, START, {
    versionNo: 2, publishedAt: '2030-01-08T12:00:00.000Z',
    changeSummary: 'Subiu: 1 · Desceu: 0 · Trocado: 0 · Adicionado: 0 · Removido: 0\nDia 3: Agachamento (subiu)',
  }), { republished: true }),
  rest: () => answer('2030-01-10', 4, published()),
  over: () => answer('2030-01-20', null, published()),
  'next-only': () => answer('2030-01-09', null, null, { next: next() }),
  return: () => answer('2030-01-07', 1, week(800, START, { intent: 'readaptacao' })),
};

/** Aluno sem semana publicada. */
export const emptyWeek = () => answer('2030-01-09', null, null);
export const weekScenario = (name) => SCENARIOS[name]?.() ?? null;

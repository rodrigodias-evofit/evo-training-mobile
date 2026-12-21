import { expect, it } from 'vitest';
import { MemoryStore } from '@/core/db/memory-store';
import { clockKey, clockText, deadline, elapsed, emptyClock, loadClock, setKey, transition } from './clock';

const target = { itemId: 'ex', setNo: 1 };
const start = { kind: 'start', target, duration: null } as const;
const rest = { kind: 'rest', target, seconds: 75 } as const;

it('retoma pelo horário depois de reabrir o treino sem nenhum tick', async () => {
  const store = new MemoryStore();
  await store.open('aluno');
  const clock = transition(transition(emptyClock(), start, 1000), rest, 34000);
  await store.transaction(() => store.put(clockKey('treino'), JSON.stringify(clock)));
  await store.close();
  await store.open('aluno');
  const restored = await loadClock(store, 'treino');
  expect(restored.times[setKey(target)]).toEqual({ work: 33 });
  expect(deadline(restored.active)).toBe(109000);
  expect(elapsed(restored.active!, 74000)).toBe(40000);
  expect(elapsed(restored.active!, 600000)).toBe(75000);
  expect((await loadClock(store, 'outro'))).toEqual(emptyClock());
});

it('desconta só a pausa explícita e mantém os milissegundos no novo alarme', () => {
  const paused = transition(transition(emptyClock(), rest, 100), { kind: 'pause' }, 1600);
  expect(deadline(paused.active)).toBeNull();
  expect(elapsed(paused.active!, 70000)).toBe(1500);
  const resumed = transition(paused, { kind: 'resume' }, 90000);
  expect(deadline(resumed.active)).toBe(163500);
  const changed = transition(resumed, { kind: 'adjust', itemId: 'ex', seconds: 30 }, 95000);
  expect(deadline(changed.active)).toBe(118500);
  expect(changed.intervals).toEqual({ ex: 30 });
  expect(transition(changed, { kind: 'reset' }, 95001).active).toBeNull();
});

it('encerra o descanso ao começar outra série e limita a execução com duração prescrita', () => {
  const clock = transition(emptyClock(), rest, 0);
  const next = transition(clock, { ...start, target: { ...target, setNo: 2 }, duration: 90 }, 19000);
  expect(next.times[setKey(target)]).toEqual({ rest: 19 });
  expect(deadline(next.active)).toBe(109000);
  expect(transition(next, { kind: 'stop' }, 300000).times['ex:2']).toEqual({ work: 90 });
  expect(clockText(3600)).toBe('01:00:00');
});

it('não aceita intervalos inválidos nem altera outro exercício em andamento', () => {
  const clock = transition(emptyClock(), rest, 0);
  for (const seconds of [0, 1.5, 3601, NaN]) {
    expect(transition(clock, { kind: 'adjust', itemId: 'ex', seconds }, 100)).toBe(clock);
  }
  expect(transition(clock, { kind: 'adjust', itemId: 'outro', seconds: 90 }, 100).active).toEqual(clock.active);
});

it('não abre um descanso atrasado ao terminar de salvar uma série já zerada', () => {
  const running = transition(emptyClock(), start, 100);
  const reset = transition(running, { kind: 'reset' }, 200);
  expect(transition(reset, { ...rest, expected: running.active! }, 300)).toBe(reset);
});

it('separa execução e descanso ao retornar depois do prazo e apaga só o rascunho já salvo', () => {
  const fields = { kg: '40', reps: '5', rpe: '7' };
  const running = transition({ ...emptyClock(), since: 1000 }, rest, 21000);
  const filled = transition(running, { kind: 'draft', target, fields }, 24500);
  expect(filled.active).toBe(running.active);
  expect(filled.drafts?.['ex:1']).toEqual(fields);
  const completed = transition(filled, { kind: 'complete', target, editing: false }, 111000);
  expect(completed.times['ex:1']).toEqual({ work: 20, rest: 75 });
  expect(completed.since).toBe(96000);
  expect(completed.active).toBeNull();
  expect(completed.drafts).toEqual({});
  const next = transition(completed, { kind: 'complete', target: { ...target, setNo: 2 }, editing: false }, 116000);
  expect(next.times['ex:2']).toEqual({ work: 20 });
  const corrected = transition(next, { kind: 'complete', target, editing: true }, 130000);
  expect(corrected.times).toEqual(next.times);
  expect(corrected.since).toBe(next.since);
});

it('salvar durante o descanso só conta a parte que já passou', () => {
  const clock = transition({ ...emptyClock(), since: 0 }, rest, 30000);
  const completed = transition(clock, { kind: 'complete', target, editing: false }, 40000);
  expect(completed.times['ex:1']).toEqual({ work: 30, rest: 10 });
  expect(completed.since).toBe(40000);
});

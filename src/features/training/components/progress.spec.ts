import { describe, expect, it } from 'vitest';
import { item } from '../week-view/testing';
import { completedItems } from './progress';

describe('progresso do treino', () => {
  const first = item({ sets: 2 });
  const second = item({ sets: null, exerciseId: first.exerciseId });
  const sets = [
    { weekItemId: first.id, setNo: 1, done: true },
    { weekItemId: first.id, setNo: 2, done: false },
    { weekItemId: second.id, setNo: 1, done: true },
  ];

  it('separa itens do mesmo exercício e ignora séries não feitas ou duplicadas', () => {
    expect([...completedItems([first, second], [...sets, sets[0]!])]).toEqual([second.id]);
  });

  it('exige todas as séries e aceita uma série quando a prescrição não indica a quantidade', () => {
    expect(completedItems([first, second], []).size).toBe(0);
    expect([...completedItems([first, second], sets.map((set) => ({ ...set, done: true })))]).toEqual([first.id, second.id]);
  });
});

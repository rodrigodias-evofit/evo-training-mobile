import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { messages } from '@/core/i18n/messages.pt-BR';
import { NOTE_MAX, noteOk, parseEffort, parseKg, parseReps, parseRpe } from './validation';

it('carga: 999 e 999,0 passam; 999,9 e 1000 não (o contrato limita a 999); uma casa decimal', () => {
  expect(parseKg('999')).toBe(999);
  expect(parseKg('999,0')).toBe(999);
  expect(parseKg('0')).toBe(0);
  expect(parseKg('62,5')).toBe(62.5);
  for (const bad of ['999,9', '1000', '-1', '62,55', 'abc', '']) expect(parseKg(bad)).toBeNull();
});

it('repetições: 999 passa; 1000 e 3,5 não', () => {
  expect(parseReps('999')).toBe(999);
  expect(parseReps('0')).toBe(0);
  for (const bad of ['1000', '3,5', '-1', '']) expect(parseReps(bad)).toBeNull();
});

it('RPE e esforço da sessão: 7,5 passa; 7,3 e 10,5 não; 1 e 10 passam', () => {
  for (const parse of [parseRpe, parseEffort]) {
    expect(parse('7,5')).toBe(7.5);
    expect(parse('1')).toBe(1);
    expect(parse('10')).toBe(10);
    for (const bad of ['7,3', '10,5', '0,5', '']) expect(parse(bad)).toBeNull();
  }
});

it('nota: 500 caracteres passam; 501 não; o campo avisa para não escrever informação de saúde', () => {
  expect(noteOk('a'.repeat(NOTE_MAX))).toBe(true);
  expect(noteOk('a'.repeat(NOTE_MAX + 1))).toBe(false);
  expect(messages.training.noteHelp).toBe('Não escreva aqui informação de saúde.');
  const form = readFileSync('src/features/training/components/FinishForm.tsx', 'utf8');
  expect(form).toContain('help={t.noteHelp}');
});

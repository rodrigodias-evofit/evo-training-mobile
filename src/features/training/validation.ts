import { messages } from '@/core/i18n/messages.pt-BR';

const num = (s: string) => (s.trim() === '' ? Number.NaN : Number(s.trim().replace(',', '.')));

/** Carga de 0 a 999 kg, com uma casa decimal. O contrato (rota 64) recusa carga acima de 999. */
export const parseKg = (s: string): number | null => {
  const v = num(s);
  return Number.isFinite(v) && v >= 0 && v <= 999 && Math.round(v * 10) === v * 10 ? v : null;
};
/** Repetições: inteiro de 0 a 999. */
export const parseReps = (s: string): number | null => {
  const v = num(s);
  return Number.isInteger(v) && v >= 0 && v <= 999 ? v : null;
};
/** RPE de 1 a 10, de meio em meio ponto. */
export const parseRpe = (s: string): number | null => {
  const v = num(s);
  return Number.isFinite(v) && v >= 1 && v <= 10 && (v * 2) % 1 === 0 ? v : null;
};
/** Esforço da sessão: 1 a 10, de meio em meio ponto. */
export const parseEffort = parseRpe;

export const NOTE_MAX = 500;
export const PAIN_NOTE_MAX = 300;
export const noteOk = (note: string) => note.length <= NOTE_MAX;
export const painNoteOk = (note: string) => note.length <= PAIN_NOTE_MAX;

/** Campo vazio vale nulo; campo preenchido precisa passar na regra. */
export function optional<T>(s: string, parse: (s: string) => T | null): { ok: true; value: T | null } | { ok: false } {
  if (s.trim() === '') return { ok: true, value: null };
  const value = parse(s);
  return value === null ? { ok: false } : { ok: true, value };
}

export const fieldErrors = messages.training.fields;

import { newId as makeId } from '@/core/id';
import { parseDate } from '@/core/i18n/input';
import type { SyncEngine } from '@/core/sync/engine';
import type { OfflinePack } from '@/core/sync/types';
import { MEAL, MEAL_KINDS, mealsAllowed, syncDataOf, zonedToIso, type LocalMeal, type MealData, type MealKind } from './meal-store';

export const DESCRIPTION_MAX = 500;

/** O que o aluno digitou. Valores vazios valem nulo. */
export interface MealForm {
  date: string; // DD/MM/AAAA
  time: string; // HH:MM
  kind: MealKind | null;
  description: string;
  kcal: string;
  protein: string;
  carbs: string;
  fat: string;
}
export type MealFormErrors = Partial<Record<'date' | 'time' | 'kind' | 'description' | 'kcal' | 'protein' | 'carbs' | 'fat', true>>;

const blank = (s: string) => s.trim() === '';
const num = (s: string) => Number(s.trim().replace(',', '.'));

/** Calorias: inteiro de 0 a 10000 (limite da entidade `meal`). */
export const parseKcal = (s: string): number | null => (/^\d{1,5}$/.test(s.trim()) && num(s) <= 10_000 ? num(s) : null);
/** Gramas: de 0 a 1000, com até uma casa (o servidor arredonda a uma casa). */
export const parseGrams = (s: string): number | null => (/^\d{1,4}([.,]\d)?$/.test(s.trim()) && num(s) <= 1000 ? num(s) : null);
const parseTime = (s: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(s.trim());
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1]}:${m[2]}` : null;
};

/** Valida o formulário. Devolve o `data` da entidade `meal` ou os campos com erro. */
export function parseMealForm(form: MealForm, tz: string, photoId: string | null): { ok: true; data: MealData } | { ok: false; errors: MealFormErrors } {
  const errors: MealFormErrors = {};
  const day = parseDate(form.date.trim());
  const time = parseTime(form.time);
  const description = form.description.trim();
  const optional = <T>(s: string, parse: (s: string) => T | null, key: keyof MealFormErrors): T | null => {
    if (blank(s)) return null;
    const value = parse(s);
    if (value === null) errors[key] = true;
    return value;
  };
  if (!day) errors.date = true;
  if (!time) errors.time = true;
  if (!form.kind || !MEAL_KINDS.includes(form.kind)) errors.kind = true;
  if (description.length < 1 || description.length > DESCRIPTION_MAX) errors.description = true;
  const kcal = optional(form.kcal, parseKcal, 'kcal');
  const proteinG = optional(form.protein, parseGrams, 'protein');
  const carbsG = optional(form.carbs, parseGrams, 'carbs');
  const fatG = optional(form.fat, parseGrams, 'fat');
  if (Object.keys(errors).length > 0 || !day || !time || !form.kind) return { ok: false, errors };
  return { ok: true, data: { eatenAt: zonedToIso(day, time, tz), kind: form.kind, description, kcal, proteinG, carbsG, fatG, photoId } };
}

export type RecordResult = { stored: true; id: string } | { stored: false; reason: 'consent' };

export interface MealRecorderDeps {
  engine: Pick<SyncEngine, 'record'>;
  /** O pacote guardado agora. Sem `health_diary: 'granted'`, nada vai para o banco local nem para a fila. */
  pack: () => Pick<OfflinePack, 'consents'> | null;
  newId?: () => string;
}

/**
 * Grava a refeição com `engine.record('meal', ...)` (HIST-ET-019): a linha local e o item da fila na mesma transação,
 * sem rede. Editar usa o mesmo id; o motor sobe a `rev`. Apagar manda `deleted: true` com a `rev` seguinte.
 */
export function createMealRecorder(d: MealRecorderDeps) {
  return {
    async save(id: string | null, data: MealData): Promise<RecordResult> {
      if (!mealsAllowed(d.pack())) return { stored: false, reason: 'consent' };
      const mealId = id ?? (d.newId ?? makeId)();
      await d.engine.record(MEAL, mealId, data, false);
      return { stored: true, id: mealId };
    },
    async remove(meal: LocalMeal): Promise<RecordResult> {
      if (!mealsAllowed(d.pack())) return { stored: false, reason: 'consent' };
      await d.engine.record(MEAL, meal.id, syncDataOf(meal), true);
      return { stored: true, id: meal.id };
    },
  };
}
export type MealRecorder = ReturnType<typeof createMealRecorder>;

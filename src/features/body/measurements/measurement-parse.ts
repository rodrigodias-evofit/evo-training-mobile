import { parseDate } from '@/core/i18n/input';
import type { MeasurementData } from './measurement-store';
import type { Metric } from './series';

/** O que o aluno digitou. Circunferência vazia vale nulo. */
export interface MeasurementForm extends Record<Metric, string> {
  date: string; // DD/MM/AAAA
}
export type MeasurementField = keyof MeasurementForm;
/** Motivo do erro de cada campo. A tela traduz pelo `messages.measurements.errors`. */
export type FieldError = 'date' | 'future' | 'tooOld' | 'weightRequired' | 'weight' | 'cm' | 'number';
export type MeasurementErrors = Partial<Record<MeasurementField, FieldError>>;

/** Faixas da entidade `measurement` (o banco também confere). */
export const RANGES: Readonly<Record<Metric, readonly [number, number]>> = {
  weightKg: [20, 400], waistCm: [10, 300], hipCm: [10, 300], chestCm: [10, 300], armCm: [10, 300], thighCm: [10, 300],
};
export const FIRST_DAY = '2000-01-01';
const CIRCUMFERENCES = ['waistCm', 'hipCm', 'chestCm', 'armCm', 'thighCm'] as const;

const tenth = (n: number) => Math.round(n * 10) / 10;

/** Número com vírgula ou ponto e até duas casas: `82,5` e `82.5` valem 82,5. Outro texto devolve nulo. */
export function parseDecimal(text: string): number | null {
  const s = text.trim();
  return /^\d{1,4}([.,]\d{1,2})?$/.test(s) ? Number(s.replace(',', '.')) : null;
}

/** Confere um valor digitado. A faixa vale para o valor digitado; o valor guardado tem uma casa. */
export function parseMetric(metric: Metric, text: string): { ok: true; value: number } | { ok: false; error: FieldError } {
  const value = parseDecimal(text);
  if (value === null) return { ok: false, error: 'number' };
  const [min, max] = RANGES[metric];
  if (value < min || value > max) return { ok: false, error: metric === 'weightKg' ? 'weight' : 'cm' };
  return { ok: true, value: tenth(value) };
}

/** Valor digitado já válido, para a diferença na hora. Campo vazio ou com erro devolve nulo. */
export function typedValue(metric: Metric, text: string): number | null {
  if (text.trim() === '') return null;
  const parsed = parseMetric(metric, text);
  return parsed.ok ? parsed.value : null;
}

/** Valida o formulário. `today` é o dia de hoje no fuso da equipe (AAAA-MM-DD). Devolve o `data` da entidade ou os erros. */
export function parseMeasurementForm(form: MeasurementForm, today: string): { ok: true; data: MeasurementData } | { ok: false; errors: MeasurementErrors } {
  const errors: MeasurementErrors = {};
  const day = parseDate(form.date.trim());
  if (!day) errors.date = 'date';
  else if (day < FIRST_DAY) errors.date = 'tooOld';
  else if (day > today) errors.date = 'future';

  let weightKg = 0;
  if (form.weightKg.trim() === '') errors.weightKg = 'weightRequired';
  else {
    const weight = parseMetric('weightKg', form.weightKg);
    if (weight.ok) weightKg = weight.value;
    else errors.weightKg = weight.error;
  }
  const cm: Record<(typeof CIRCUMFERENCES)[number], number | null> = { waistCm: null, hipCm: null, chestCm: null, armCm: null, thighCm: null };
  for (const key of CIRCUMFERENCES) {
    if (form[key].trim() === '') continue;
    const parsed = parseMetric(key, form[key]);
    if (parsed.ok) cm[key] = parsed.value;
    else errors[key] = parsed.error;
  }
  if (Object.keys(errors).length > 0 || !day) return { ok: false, errors };
  return { ok: true, data: { measuredOn: day, weightKg, ...cm } };
}

/** Formulário com os valores de uma medida (vírgula como separador). Sem medida, a data é hoje e o resto fica vazio. */
export function formOf(m: MeasurementData | null, today: string): MeasurementForm {
  const text = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n).replace('.', ','));
  const day = m?.measuredOn ?? today;
  return {
    date: day.split('-').reverse().join('/'),
    weightKg: text(m?.weightKg), waistCm: text(m?.waistCm), hipCm: text(m?.hipCm), chestCm: text(m?.chestCm), armCm: text(m?.armCm), thighCm: text(m?.thighCm),
  };
}

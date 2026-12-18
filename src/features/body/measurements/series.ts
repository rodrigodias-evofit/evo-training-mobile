import type { components } from '@/api/schema';

/**
 * Série, diferença e resumo das medidas (HIST-ET-025, RF-9.2, L-52). Funções puras, sem rede e sem registro.
 * A web tem a mesma lógica, com os mesmos vetores de teste.
 */
export type MeasurementDto = components['schemas']['MeasurementDto'];
export type Metric = 'weightKg' | 'waistCm' | 'hipCm' | 'chestCm' | 'armCm' | 'thighCm';
export const METRICS: readonly Metric[] = ['weightKg', 'waistCm', 'hipCm', 'chestCm', 'armCm', 'thighCm'];
export interface Point { date: string; value: number }

/** O que a série precisa de cada linha. `MeasurementDto` serve; a linha do aparelho também. */
export type SeriesItem = Pick<MeasurementDto, 'id' | 'measuredOn' | 'createdAt' | Metric>;

export const unitOf = (metric: Metric) => (metric === 'weightKg' ? 'kg' : 'cm');

const tenth = (n: number) => Math.round(n * 10) / 10;
const newestFirst = (a: SeriesItem, b: SeriesItem) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);

/** Por data e por medida vale o valor não nulo da linha mais recente (createdAt, depois id). Saída em ordem crescente de data. */
export function seriesFor(items: readonly SeriesItem[], metric: Metric): Point[] {
  const byDate = new Map<string, SeriesItem[]>();
  for (const item of items) byDate.set(item.measuredOn, [...(byDate.get(item.measuredOn) ?? []), item]);
  const points: Point[] = [];
  for (const [date, rows] of byDate) {
    const value = [...rows].sort(newestFirst).find((row) => row[metric] !== null)?.[metric];
    if (value !== undefined && value !== null) points.push({ date, value });
  }
  return points.sort((a, b) => a.date.localeCompare(b.date));
}

export interface Summary { first: Point; previous: Point; last: Point; deltaFromFirst: number; deltaFromPrevious: number }

/**
 * Formulário "Registrar medidas": o valor digitado ainda não está guardado. O primeiro registro é `points[0]` e o último é
 * `points[points.length - 1]`. Sem registro anterior, não há comparação.
 */
export function diffAgainst(points: readonly Point[], typed: number): { fromFirst: number; fromLast: number } | null {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;
  return { fromFirst: tenth(typed - first.value), fromLast: tenth(typed - last.value) };
}

/** Tela de evolução: o registro olhado é o mais recente (`last`); o "último registro" de comparação é o anterior a ele. */
export function summarize(points: readonly Point[]): Summary | null {
  if (points.length < 2) return null;
  const first = points[0]!;
  const previous = points[points.length - 2]!;
  const last = points[points.length - 1]!;
  return { first, previous, last, deltaFromFirst: tenth(last.value - first.value), deltaFromPrevious: tenth(last.value - previous.value) };
}

import { formatDay } from '@/core/i18n/format';
import type { Point } from './series';

export interface Chart {
  path: string;
  dots: { x: number; y: number; label: string }[];
}

const DAY_MS = 86_400_000;
const daysOf = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Geometria do gráfico. Caixa `width` x `height`, margem `pad`. O x é proporcional à data: o primeiro ponto fica em `pad` e o
 * último em `width - pad`. O y tem folga de 10% da amplitude; valor menor fica mais baixo. Amplitude zero centraliza a linha.
 */
export function buildChart(points: readonly Point[], width = 320, height = 160, pad = 24): Chart {
  if (points.length === 0) return { path: '', dots: [] };
  const days = points.map((point) => daysOf(point.date));
  const values = points.map((point) => point.value);
  const firstDay = Math.min(...days);
  const spanDays = Math.max(...days) - firstDay;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const lo = min - span * 0.1;
  const hi = max + span * 0.1;
  const innerW = width - 2 * pad;
  const innerH = height - 2 * pad;
  const xOf = (day: number) => (spanDays === 0 ? width / 2 : pad + ((day - firstDay) / spanDays) * innerW);
  const yOf = (value: number) => (span === 0 ? height / 2 : pad + ((hi - value) / (hi - lo)) * innerH);
  const dots = points.map((point, i) => ({ x: round(xOf(days[i]!)), y: round(yOf(point.value)), label: formatDay(point.date) }));
  const path = dots.map((dot, i) => `${i === 0 ? 'M' : 'L'} ${dot.x} ${dot.y}`).join(' ');
  return { path, dots };
}

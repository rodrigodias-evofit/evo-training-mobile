import { formatDistance, formatDuration, formatKg, formatNumber } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import type { AthleteBlock, AthleteItem } from './api';

const t = messages.week;

/** Quanto fazer: "3 séries de 10 repetições por lado". Nulo quando o item não traz quantidade; o formato do bloco a dá. */
export function amountText({ sets, reps, durationSec, distanceM, calories, perSide }: AthleteItem): string | null {
  const amounts = [
    reps === null ? null : t.reps(reps),
    durationSec === null ? null : formatDuration(durationSec),
    distanceM === null ? null : formatDistance(distanceM),
    calories === null ? null : t.calories(calories),
  ].filter((text) => text !== null).join(t.and);
  if (sets === null && !amounts) return perSide ? t.perSideOnly : null;
  const text = sets === null ? amounts : amounts ? t.setsOf(t.sets(sets), amounts) : t.sets(sets);
  return perSide ? `${text} ${t.perSide}` : text;
}

/** Marcas de 1RM em kg por exercício. Nulo quando o aplicativo ainda não sabe as marcas. */
export type Marks = ReadonlyMap<string, number> | null;

function percentText({ exerciseId }: AthleteItem, value: number, marks: Marks): string {
  const percent = t.percent(formatNumber(value));
  const kg = marks?.get(exerciseId);
  if (kg !== undefined) return `${percent} ${t.percentMark(formatKg(kg))}`;
  return `${percent} ${t.oneRm} ${marks ? t.percentNoMark : t.percentUnknown}`;
}

/** Com que carga e com que esforço. Carga sem valor nunca vira número (L-99): o aluno lê o que fazer. */
export function loadTexts(item: AthleteItem, marks: Marks): string[] {
  const { loadKind, loadValue, rpe } = item;
  const effort = rpe === null ? [] : [t.rpe(formatNumber(rpe))];
  switch (loadKind) {
    case 'none':
      return effort;
    case 'rpe': {
      const value = loadValue ?? rpe;
      return [value === null ? t.loadUnset : t.rpe(formatNumber(value))];
    }
    case 'kg':
      return [loadValue === null ? t.loadUnset : t.load(formatKg(loadValue)), ...effort];
    case 'pct_1rm':
      return [loadValue === null ? t.loadUnset : percentText(item, loadValue, marks), ...effort];
  }
}

/** Nome do formato e o que ele pede, em português. Sem o número do formato, sai só o nome. */
export function formatTexts({ format, formatParams: p }: Pick<AthleteBlock, 'format' | 'formatParams'>): { name: string; help: string | null } | null {
  if (format === null) return null;
  const one = (text: { name: string; full: (n: number) => string; help: (n: number) => string }, n: number | null | undefined) =>
    typeof n === 'number' ? { name: text.full(n), help: text.help(n) } : { name: text.name, help: null };
  switch (format) {
    case 'amrap':
    case 'emom':
    case 'engine':
      return one(t.formats[format], p.minutes);
    case 'n_rounds':
      return one(t.formats.n_rounds, p.rounds);
    case 'death_by':
      return one(t.formats.death_by, p.step);
    case 'intervals': {
      const { name, full, help } = t.formats.intervals;
      return typeof p.everyMin === 'number' && typeof p.times === 'number'
        ? { name: full(p.everyMin, p.times), help: help(p.everyMin, p.times) } : { name, help: null };
    }
    default:
      return t.formats[format];
  }
}

import { formatKg } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';

const t = messages.wod;

export type Scale = 'rx' | 'scaled';
export type ResultKind = 'time' | 'rounds_reps' | 'load';

/** Dados da entidade `wod_result`, iguais a `SyncWodResultData` do contrato. */
export type WodResultData = {
  wodId: string;
  scale: Scale;
  resultKind: ResultKind;
  timeMs: number | null;
  rounds: number | null;
  extraReps: number | null;
  loadKg: number | null;
  performedAt: string;
};

/** Os campos de valor de um resultado, sem o WOD e sem a hora. */
export type ResultValue = Pick<WodResultData, 'scale' | 'resultKind' | 'timeMs' | 'rounds' | 'extraReps' | 'loadKg'>;

/** Tempo em `m:ss`, `mm:ss` ou `mmm:ss`; segundos de 00 a 59; de 1 s a 600 min (o limite da API). */
export function parseTime(text: string): number | null {
  const m = /^(\d{1,3}):([0-5]\d)$/.exec(text.trim());
  if (!m) return null;
  const ms = (Number(m[1]) * 60 + Number(m[2])) * 1000;
  return ms >= 1000 && ms <= 36_000_000 ? ms : null;
}

export const formatTime = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/** Número inteiro de 0 a 999. */
export function parseCount(text: string): number | null {
  return /^\d{1,3}$/.test(text.trim()) ? Number(text.trim()) : null;
}

/** Carga de 0 a 999 kg, com vírgula ou ponto e até duas casas. */
export function parseLoad(text: string): number | null {
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(text.trim())) return null;
  const kg = Number(text.trim().replace(',', '.'));
  return kg <= 999 ? kg : null;
}

/** O que a pessoa digitou. Cada campo é texto até a validação. */
export interface ResultInput {
  scale: Scale | null;
  resultKind: ResultKind | null;
  time: string;
  rounds: string;
  extraReps: string;
  loadKg: string;
}

export type ResultField = 'scale' | 'kind' | 'time' | 'rounds' | 'extraReps' | 'loadKg';
export type ResultErrors = Partial<Record<ResultField, string>>;

/** Campos que cada tipo de resultado mostra. */
export const FIELDS_OF: Record<ResultKind, readonly ('time' | 'rounds' | 'extraReps' | 'loadKg')[]> = {
  time: ['time'],
  rounds_reps: ['rounds', 'extraReps'],
  load: ['loadKg'],
};

/**
 * Valida o formulário. Cada campo inválido ganha a própria mensagem; o resto do que a pessoa digitou fica.
 * Só os campos do tipo escolhido entram no valor; os outros vão nulos, como o contrato pede.
 */
export function readResult(input: ResultInput, allowed: readonly ResultKind[]): { ok: true; value: ResultValue } | { ok: false; errors: ResultErrors } {
  const errors: ResultErrors = {};
  if (input.scale === null) errors.scale = t.fields.scale;
  const kind = input.resultKind !== null && allowed.includes(input.resultKind) ? input.resultKind : null;
  if (kind === null) errors.kind = t.fields.kind;
  const timeMs = kind === 'time' ? parseTime(input.time) : null;
  const rounds = kind === 'rounds_reps' ? parseCount(input.rounds) : null;
  const extraReps = kind === 'rounds_reps' ? parseCount(input.extraReps) : null;
  const loadKg = kind === 'load' ? parseLoad(input.loadKg) : null;
  if (kind === 'time' && timeMs === null) errors.time = t.fields.time;
  if (kind === 'rounds_reps' && rounds === null) errors.rounds = t.fields.rounds;
  if (kind === 'rounds_reps' && extraReps === null) errors.extraReps = t.fields.extraReps;
  if (kind === 'load' && loadKg === null) errors.loadKg = t.fields.loadKg;
  if (Object.keys(errors).length > 0 || input.scale === null || kind === null) return { ok: false, errors };
  return { ok: true, value: { scale: input.scale, resultKind: kind, timeMs, rounds, extraReps, loadKg } };
}

/** O formulário preenchido com um resultado já salvo, para editar. */
export function inputOf(value: ResultValue | null, allowed: readonly ResultKind[]): ResultInput {
  const only = allowed.length === 1 ? allowed[0] ?? null : null;
  if (!value) return { scale: null, resultKind: only, time: '', rounds: '', extraReps: '', loadKg: '' };
  return {
    scale: value.scale,
    resultKind: value.resultKind,
    time: value.timeMs === null ? '' : formatTime(value.timeMs),
    rounds: value.rounds === null ? '' : String(value.rounds),
    extraReps: value.extraReps === null ? '' : String(value.extraReps),
    loadKg: value.loadKg === null ? '' : String(value.loadKg).replace('.', ','),
  };
}

/** O valor em texto: "12:05", "5 rodadas + 3 repetições" ou "60 kg". */
export function valueText(value: ResultValue): string {
  switch (value.resultKind) {
    case 'time':
      return value.timeMs === null ? '' : formatTime(value.timeMs);
    case 'rounds_reps':
      return t.roundsValue(value.rounds ?? 0, value.extraReps ?? 0);
    case 'load':
      return value.loadKg === null ? '' : formatKg(value.loadKg);
  }
}

/** "Rx · 12:05". */
export const resultText = (value: ResultValue) => t.mine(t.scales[value.scale], valueText(value));

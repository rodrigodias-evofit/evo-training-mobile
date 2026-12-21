import type { LocalStore } from '@/core/db/local-store';

export type AlertStatus = 'ready' | 'denied' | 'approximate';
export type Phase = 'work' | 'rest';
export interface Target { itemId: string; setNo: number }
export interface Running extends Target {
  phase: Phase;
  startedAt: number | null;
  accumulated: number;
  limit: number | null;
}
export interface SetDraft { kg: string; reps: string; rpe: string }
interface Times { work?: number; rest?: number }
export interface Clock {
  active: Running | null;
  intervals: Record<string, number>;
  times: Record<string, Times>;
  drafts?: Record<string, SetDraft>;
  since?: number;
}
export const emptyClock = (): Clock => ({ active: null, intervals: {}, times: {} });
export const clockKey = (id: string) => `training.clock.v1.${id}`;
export const setKey = (target: Target) => `${target.itemId}:${target.setNo}`;
export const DEFAULT_REST = 60;
export const validInterval = (value: number) => Number.isInteger(value) && value >= 1 && value <= 3600;

export async function loadClock(store: LocalStore, id: string): Promise<Clock> {
  try {
    const raw = await store.get(clockKey(id));
    if (raw) {
      const value: Clock = JSON.parse(raw);
      const a = value?.active;
      if (value?.times && value.intervals && (a === null || (
        typeof a?.itemId === 'string' && Number.isInteger(a.setNo) && a.setNo > 0 &&
        (a.startedAt === null || Number.isFinite(a.startedAt)) && Number.isFinite(a.accumulated) && a.accumulated >= 0 &&
        ((a.phase === 'rest' && a.limit !== null && validInterval(a.limit)) ||
          (a.phase === 'work' && (a.limit === null || (Number.isInteger(a.limit) && a.limit > 0))))
      ))) return value;
    }
  } catch { /* Um relógio indisponível não impede o registro de séries. */ }
  return emptyClock();
}

// O SO pode suspender o JavaScript. O intervalo só atualiza a tela. A hora do aparelho mede o tempo.
export function elapsed(active: Running, now: number) {
  const ms = active.accumulated + (active.startedAt === null ? 0 : Math.max(0, now - active.startedAt));
  return active.limit === null ? ms : Math.min(ms, active.limit * 1000);
}
export function deadline(active: Running | null) {
  if (!active || active.startedAt === null || active.limit === null) return null;
  return active.startedAt + active.limit * 1000 - active.accumulated;
}
export function clockText(seconds: number) {
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(seconds / 3600);
  return [h ? pad(h) : null, pad(Math.floor(seconds / 60) % 60), pad(seconds % 60)].filter(Boolean).join(':');
}

export type Command =
  | { kind: 'draft'; target: Target; fields: SetDraft }
  | { kind: 'complete'; target: Target; editing: boolean }
  | { kind: 'start'; target: Target; duration: number | null }
  | { kind: 'rest'; target: Target; seconds: number; expected?: Running }
  | { kind: 'adjust'; itemId: string; seconds: number }
  | { kind: 'pause' | 'resume' | 'stop' | 'reset' };

function stop(clock: Clock, now: number): Clock {
  const a = clock.active;
  if (!a) return clock;
  const key = setKey(a);
  const time = Math.floor(elapsed(a, now) / 1000);
  const pair = a.phase === 'work' ? { work: time } : { ...clock.times[key], rest: time };
  return { ...clock, active: null, times: { ...clock.times, [key]: pair } };
}

// A série livre ocupa o tempo entre o término do último descanso e o toque do aluno.
function recordWork(clock: Clock, target: Target, now: number) {
  if (clock.active) return stop(clock, now);
  const key = setKey(target);
  if (clock.since === undefined || clock.times[key]?.work !== undefined) return clock;
  const work = Math.max(0, Math.floor((now - clock.since) / 1000));
  return { ...clock, times: { ...clock.times, [key]: { work } } };
}

export function transition(clock: Clock, action: Command, now: number): Clock {
  const a = clock.active;
  switch (action.kind) {
    case 'draft':
      return { ...clock, drafts: { ...clock.drafts, [setKey(action.target)]: action.fields } };
    case 'complete': {
      const key = setKey(action.target);
      if (a && setKey(a) !== key) return clock;
      const drafts = { ...clock.drafts };
      delete drafts[key];
      if (action.editing) return { ...clock, drafts };
      const end = a?.phase === 'rest' ? deadline(a) : null;
      return { ...recordWork(clock, action.target, now), drafts, since: Math.min(end ?? now, now) };
    }
    case 'start':
      if (a?.phase === 'work') return clock;
      return { ...stop(clock, now), active: { ...action.target, phase: 'work', startedAt: now, accumulated: 0, limit: action.duration } };
    case 'rest':
      // Se o aluno zerou ou trocou a série enquanto o registro era salvo, respeita a ação mais recente.
      if (action.expected && action.expected !== a) return clock;
      if (a && (a.phase === 'rest' || setKey(a) !== setKey(action.target))) return clock;
      return { ...recordWork(clock, action.target, now), active: { ...action.target, phase: 'rest', startedAt: now, accumulated: 0, limit: action.seconds } };
    case 'adjust': {
      if (!validInterval(action.seconds)) return clock;
      const active = a?.itemId === action.itemId && a.phase === 'rest' ? { ...a, limit: action.seconds } : a;
      return { ...clock, active, intervals: { ...clock.intervals, [action.itemId]: action.seconds } };
    }
    case 'pause':
      return a && a.startedAt !== null ? { ...clock, active: { ...a, accumulated: elapsed(a, now), startedAt: null } } : clock;
    case 'resume':
      return a?.startedAt === null ? { ...clock, active: { ...a, startedAt: now } } : clock;
    case 'stop':
      return stop(clock, now);
    case 'reset':
      return { ...clock, active: null };
  }
}

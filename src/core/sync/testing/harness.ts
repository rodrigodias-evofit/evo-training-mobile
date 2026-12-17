import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi } from 'vitest';
import type { LocalStore } from '@/core/db/local-store';
import { MemoryStore } from '@/core/db/memory-store';
import { NodeSqliteStore } from '@/core/db/testing/node-sqlite-store';
import { SyncEngine } from '../engine';
import { SYNC_KEYS } from '../outbox';
import { PACK_KEYS } from '../pack';
import type { OfflinePack } from '../types';
import { FakeSyncServer } from './fake-sync-server';

/** Só para teste: os dois bancos do critério 1 (memória e `node:sqlite`, o mesmo SQL do aparelho). */
export const STORES: [string, () => LocalStore][] = [
  ['MemoryStore', () => new MemoryStore()],
  ['node:sqlite', () => new NodeSqliteStore(mkdtempSync(join(tmpdir(), 'evo-sync-')))],
];

export const USER_A = 'aluno-a';
export const DEVICE = '00000000-0000-7000-8000-00000000d001';
export const uuid = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

export function packWith(change: Partial<OfflinePack> & { health?: OfflinePack['consents']['health'] } = {}): OfflinePack {
  const { health = 'granted', ...rest } = change;
  return {
    schemaVersion: 1,
    generatedAt: '2027-03-01T12:00:00.000Z',
    team: { name: 'Equipe Exemplo', accentHex: null, timezone: 'America/Sao_Paulo' },
    athlete: { id: uuid(900), name: 'Aluno Exemplo' },
    profile: { goal: null, level: null, daysPerWeek: null, minutesPerSession: null },
    consents: { health, health_diary: 'none', meal_ai: 'none', album: 'none', album_coach: 'none', bodyfat: 'none' },
    weeks: { current: null, next: null },
    exercises: [],
    recentSessions: [],
    ...rest,
  };
}

/** Guarda um pacote no banco como se a rota 63 o tivesse mandado. */
export const savePack = (store: LocalStore, pack: OfflinePack, etag = '"e1"') =>
  store.transaction(async () => {
    await store.put(PACK_KEYS.pack, JSON.stringify(pack));
    await store.put(PACK_KEYS.etag, etag);
  });

export async function setup(makeStore: () => LocalStore, opts: { user?: string; health?: OfflinePack['consents']['health'] } = {}) {
  const store = makeStore();
  await store.open(USER_A);
  await store.transaction(() => store.put(SYNC_KEYS.owner, USER_A));
  await savePack(store, packWith({ health: opts.health ?? 'granted' }));
  const server = new FakeSyncServer();
  let t = Date.parse('2027-03-01T12:00:00.000Z');
  let n = 0;
  let user: string | null = opts.user ?? USER_A;
  const refreshPack = vi.fn(async () => undefined);
  const engine = new SyncEngine({
    store, api: server, now: () => t, newId: () => uuid(5000 + ++n), deviceId: DEVICE,
    sessionUserId: () => user, refreshPack, rnd: () => 0.5,
  });
  return {
    store, server, engine, refreshPack,
    clock: { now: () => t, advance: (ms: number) => void (t += ms) },
    setUser: (next: string | null) => void (user = next),
  };
}

/** Uma sessão com `n` séries, gravadas pelo motor. */
export async function sessionWithSets(engine: SyncEngine, sessionId: string, n: number, first = 1) {
  await engine.record('session', sessionId, {
    weekVersionId: uuid(800), dayIndex: 1, deviceId: DEVICE, startedAt: '2027-03-01T12:00:00.000Z', finishedAt: null, effortRpe: null, note: null,
  });
  const sets: string[] = [];
  for (let i = 0; i < n; i++) {
    const id = uuid(first + i);
    sets.push(id);
    await engine.record('set', id, setData(sessionId, i + 1));
  }
  return sets;
}

export const setData = (sessionId: string, setNo: number, change: Record<string, unknown> = {}) => ({
  sessionId, weekItemId: uuid(700), exerciseId: uuid(600), setNo, loadKg: 50, reps: 5, rpe: 8, done: true, performedAt: '2027-03-01T12:00:00.000Z', ...change,
});

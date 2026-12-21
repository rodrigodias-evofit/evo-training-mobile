import { describe, expect, it } from 'vitest';
import { packWith, setup, STORES, uuid } from '@/core/sync/testing/harness';
import type { RecentSession } from '@/core/sync/types';
import { lastLoadFor } from './last-workout';
import { createRecorder, openSession, sessionHasSets, setRows } from './recorder';

const VERSION = uuid(800);
const DAY = 24 * 60 * 60_000;

describe.each(STORES)('gravador do treino (%s)', (_, makeStore) => {
  async function start(skewMs = 0) {
    const h = await setup(makeStore);
    let n = 0;
    const recorder = createRecorder({ engine: h.engine, store: h.store, now: () => h.clock.now() + skewMs, newId: () => uuid(3000 + ++n), deviceId: uuid(999) });
    return { ...h, recorder };
  }

  it('abrir e reabrir sem salvar deixa só um rascunho local, inclusive em aberturas simultâneas', async () => {
    const { recorder, store, engine, server } = await start();
    const [id, second] = await Promise.all([recorder.startSession(1, VERSION), recorder.startSession(1, VERSION)]);
    expect(second).toBe(id);
    expect(await store.getRows('session')).toHaveLength(1);
    expect(await store.outbox.count()).toBe(0);
    await engine.flush();
    expect(server.live('session')).toHaveLength(0);
    expect(await recorder.startSession(1, VERSION)).toBe(id);
    const input = { sessionId: id, weekItemId: uuid(700), exerciseId: uuid(600), loadKg: null, reps: 8, rpe: null, done: true };
    await recorder.saveSet({ ...input, setNo: 1 });
    await recorder.saveSet({ ...input, setNo: 2 });
    expect((await store.outbox.peek(10)).map((row) => row.entity)).toEqual(['session', 'set', 'set']);
    await engine.flush();
    expect(server.live('session')).toHaveLength(1);
    expect(server.live('set')).toHaveLength(2);
  });

  it('o primeiro alerta de dor inclui a sessão antes do alerta mesmo sem séries', async () => {
    const { recorder, store, engine } = await start();
    const sessionId = await recorder.startSession(1, VERSION);
    await engine.record('pain_alert', uuid(103), { sessionId, exerciseId: uuid(600), note: null });
    expect((await store.outbox.peek(10)).map((row) => row.entity)).toEqual(['session', 'pain_alert']);
  });

  it('retoma a sessão aberta do mesmo dia; a série com o mesmo (sessão, item, número) reaproveita o id', async () => {
    const { recorder, store } = await start();
    const id = await recorder.startSession(1, VERSION);
    expect(await recorder.startSession(1, VERSION)).toBe(id);
    const input = { sessionId: id, weekItemId: uuid(700), exerciseId: uuid(600), setNo: 1, loadKg: 50, reps: 5, rpe: 8, done: true };
    const set = await recorder.saveSet(input);
    expect(await recorder.saveSet({ ...input, reps: 6 })).toBe(set);
    expect(await setRows(store)).toEqual([expect.objectContaining({ id: set, rev: 2, data: expect.objectContaining({ reps: 6 }) })]);
    await recorder.deleteSet(set);
    expect(await setRows(store)).toEqual([]);
  });

  it('critério 12c: sem série salva, sessionHasSets é falso; com 1 série, verdadeiro; finalizar fecha a sessão', async () => {
    const { recorder, store } = await start();
    const id = await recorder.startSession(2, VERSION);
    expect(await sessionHasSets(store, id)).toBe(false);
    await recorder.saveSet({ sessionId: id, weekItemId: uuid(700), exerciseId: uuid(600), setNo: 1, loadKg: null, reps: 5, rpe: null, done: true });
    expect(await sessionHasSets(store, id)).toBe(true);
    await recorder.finishSession(id, { effortRpe: 7.5, note: null });
    expect(await openSession(store, VERSION, 2)).toBeNull();
    expect(await recorder.startSession(2, VERSION)).not.toBe(id);
  });

  it.each([['3 dias atrasado', -3 * DAY], ['3 dias adiantado', 3 * DAY]])('critério 12d: relógio %s: performedAt é do aparelho e o motor envia', async (_label, skew) => {
    const { recorder, engine, server, clock } = await start(skew);
    const id = await recorder.startSession(1, VERSION);
    await recorder.saveSet({ sessionId: id, weekItemId: uuid(700), exerciseId: uuid(600), setNo: 1, loadKg: 60, reps: 5, rpe: 8, done: true });
    await engine.flush();
    const [set] = server.live('set');
    expect((set?.data as { performedAt: string }).performedAt).toBe(new Date(clock.now() + skew).toISOString());
  });
});

it('critério 12d: a última carga vem da série de maior receivedAt, mesmo com performedAt menor', () => {
  const set = (n: number, loadKg: number, performedAt: string, receivedAt: string) => ({
    id: uuid(n), weekItemId: uuid(700), exerciseId: uuid(600), setNo: 1, loadKg, reps: 5, rpe: 8, done: true, performedAt, receivedAt,
  });
  const session: RecentSession = {
    id: uuid(1), weekVersionId: VERSION, dayIndex: 1, startedAt: '2027-03-01T10:00:00Z', finishedAt: null, effortRpe: null,
    sets: [set(10, 80, '2027-03-09T10:00:00Z', '2027-03-02T10:00:00Z'), set(11, 70, '2027-02-20T10:00:00Z', '2027-03-05T10:00:00Z')],
  };
  expect(lastLoadFor(packWith({ recentSessions: [session] }), uuid(600))?.loadKg).toBe(70);
  expect(lastLoadFor(packWith(), uuid(600))).toBeNull();
});

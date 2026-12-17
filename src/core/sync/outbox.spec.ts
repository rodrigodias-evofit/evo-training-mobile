import { describe, expect, it } from 'vitest';
import { messages } from '@/core/i18n/messages.pt-BR';
import { ALL, discardDead, isStale, listDead, peekSendable, STALE_AFTER_MS, summarize } from './outbox';
import { heldByPack, loadPack } from './pack';
import { STORES, sessionWithSets, setup, uuid } from './testing/harness';

const S = uuid(100);

describe.each(STORES)('pendências (%s)', (_, makeStore) => {
  it('critério 7: o contador mostra os pendentes; os mortos aparecem com o motivo traduzido e saem com "Descartar"', async () => {
    const { engine, server, store } = await setup(makeStore);
    await sessionWithSets(engine, S, 3);
    let summary = await summarize(store, heldByPack(await loadPack(store)));
    expect(summary).toMatchObject({ pending: 4, byEntity: { session: 1, set: 3 }, dead: [] });

    server.reject.set(uuid(2), 'VALIDATION');
    server.script.push({ status: 'network' });
    await engine.flush();
    summary = await summarize(store, heldByPack(await loadPack(store)));
    expect(summary.pending).toBe(4);
    await engine.flush({ force: true }); // "Tentar agora" ignora o recuo
    summary = await summarize(store, heldByPack(await loadPack(store)));
    expect(summary.pending).toBe(0);
    expect(summary.dead).toEqual([expect.objectContaining({ entity: 'set', id: uuid(2), reason: 'VALIDATION' })]);
    expect(messages.training.reasons[summary.dead[0]!.reason]).toBe('Dado inválido');

    await discardDead(store, summary.dead[0]!.seq);
    expect(await listDead(store)).toEqual([]);
    expect((await store.getRows('set')).map(({ id }) => id)).toContain(uuid(2)); // descartar não apaga o valor local
  });

  it('critério 7: com falha contínua há mais de 24 h (relógio injetado), o aviso aparece', async () => {
    const { engine, server, store, clock } = await setup(makeStore);
    await sessionWithSets(engine, S, 1);
    server.script.push({ status: 'network' });
    await engine.flush();
    const start = clock.now();
    for (const [after, stale] of [[STALE_AFTER_MS, false], [STALE_AFTER_MS + 1, true]] as const) {
      clock.advance(start + after - clock.now());
      server.script.push({ status: 'network' });
      await engine.flush({ force: true });
      expect(isStale(await summarize(store, () => false), clock.now())).toBe(stale);
    }
    await engine.flush({ force: true });
    expect(isStale(await summarize(store, () => false), clock.now())).toBe(false);
  });

  it('peekSendable: 100 retidos no começo não travam o 101º', async () => {
    const { store } = await setup(makeStore);
    await store.transaction(async () => {
      for (let i = 0; i < 101; i++) await store.outbox.push({ entity: i < 100 ? 'pain_alert' : 'set', id: uuid(i), rev: 1, payload: '{}' });
    });
    const items = await peekSendable(store.outbox, 100, (i) => i.entity === 'pain_alert');
    expect(items.map(({ entity }) => entity)).toEqual(['set']);
    expect(await store.outbox.peek(ALL)).toHaveLength(101);
  });
});

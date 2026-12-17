import { describe, expect, it, vi } from 'vitest';
import { ALL, listDead, markDeadNote } from './outbox';
import { loadPack, PACK_KEYS, refreshPack } from './pack';
import { packWith, savePack, sessionWithSets, setup, STORES, uuid } from './testing/harness';
import type { OfflinePack, PackAnswer, PackApi } from './types';

const S = uuid(100);
const api = (answers: PackAnswer[]): PackApi & { calls: (string | null)[] } => {
  const calls: (string | null)[] = [];
  return { calls, getPack: async (etag) => (calls.push(etag), answers.shift() ?? { status: 'network' }) };
};
const pain = (n: number) => ({ sessionId: S, exerciseId: uuid(600), note: `nota ${n}` });

describe.each(STORES)('pacote sem internet (%s)', (_, makeStore) => {
  it('critério 12: If-None-Match; 304 não altera o pacote; 200 troca o pacote inteiro, sem mesclar', async () => {
    const { store } = await setup(makeStore);
    const old = { ...packWith(), wods: [{ id: 'antigo' }] } as OfflinePack;
    await savePack(store, old, '"e1"');
    const fresh = packWith({ team: { name: 'Equipe Nova', accentHex: null, timezone: 'America/Sao_Paulo' } });
    const fake = api([{ status: 304 }, { status: 200, etag: '"e2"', pack: fresh }]);

    expect(await refreshPack(fake, store)).toBe('unchanged');
    expect(await loadPack(store)).toEqual(old);
    expect(await store.get(PACK_KEYS.fetchedAt)).not.toBeNull();

    expect(await refreshPack(fake, store)).toBe('updated');
    expect(fake.calls).toEqual(['"e1"', '"e1"']);
    expect(await loadPack(store)).toEqual(fresh);
    expect((await loadPack(store))?.wods).toBeUndefined();
    expect(await store.get(PACK_KEYS.etag)).toBe('"e2"');
  });

  it('critério 12: sem internet, o pacote local é lido sem esperar a rede', async () => {
    const { store } = await setup(makeStore);
    const getPack = vi.fn(() => new Promise<PackAnswer>(() => undefined)); // a rede nunca responde
    expect((await loadPack(store))?.schemaVersion).toBe(1);
    expect(getPack).not.toHaveBeenCalled();
    expect(await refreshPack(api([{ status: 'network' }]), store)).toBe('offline');
    expect((await loadPack(store))?.consents.health).toBe('granted');
  });

  it('critério 12b: revoked apaga os alertas de dor (linhas, fila e notas) e mantém séries e sessões', async () => {
    const { store, engine } = await setup(makeStore);
    await sessionWithSets(engine, S, 2);
    await store.transaction(async () => {
      await store.putRow('pain_alert', uuid(50), 1, pain(1));
      await store.putRow('pain_alert', uuid(51), 1, pain(2));
      await store.outbox.push({ entity: 'pain_alert', id: uuid(50), rev: 1, payload: JSON.stringify({ deleted: false, data: pain(1) }) });
      const seq = await store.outbox.push({ entity: 'pain_alert', id: uuid(51), rev: 1, payload: JSON.stringify({ deleted: false, data: pain(2) }) });
      await markDeadNote(store, { seq, entity: 'pain_alert', id: uuid(51) }, 'VALIDATION', 0);
    });
    for (const health of ['stale', 'declined', 'none', 'granted'] as const) {
      await refreshPack(api([{ status: 200, etag: `"${health}"`, pack: packWith({ health }) }]), store);
      expect(await store.getRows('pain_alert')).toHaveLength(2);
      expect(await listDead(store)).toHaveLength(1);
    }
    await refreshPack(api([{ status: 200, etag: '"r"', pack: packWith({ health: 'revoked' }) }]), store);
    expect(await store.getRows('pain_alert')).toEqual([]);
    expect(await listDead(store)).toEqual([]);
    expect((await store.outbox.peek(ALL)).map(({ entity }) => entity)).toEqual(['session', 'set', 'set']);
    expect(await store.getRows('set')).toHaveLength(2);
    expect(await store.getRows('session')).toHaveLength(1);
  });

  it('critério 12b: texto antigo não perde registro; granted envia uma vez; revoked depois de stale apaga', async () => {
    for (const end of ['granted', 'revoked'] as const) {
      const { store, engine, server } = await setup(makeStore, { health: 'stale' });
      await sessionWithSets(engine, S, 1);
      await engine.record('pain_alert', uuid(50), pain(1));
      await engine.flush();
      expect(server.opsWith(uuid(50))).toBe(0);
      expect(server.live('set')).toHaveLength(1);
      expect((await store.outbox.peek(ALL)).map(({ id, attempts }) => [id, attempts])).toEqual([[uuid(50), 0]]);
      await refreshPack(api([{ status: 200, etag: `"${end}"`, pack: packWith({ health: end }) }]), store);
      await engine.flush({ force: true });
      if (end === 'granted') {
        expect(server.opsWith(uuid(50))).toBe(1);
        expect(server.live('pain_alert')[0]?.data).toEqual(pain(1));
      } else {
        expect(server.opsWith(uuid(50))).toBe(0);
        expect(await store.getRows('pain_alert')).toEqual([]);
      }
      expect(await store.outbox.count()).toBe(0);
    }
  });
});

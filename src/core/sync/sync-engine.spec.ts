import { describe, expect, it, vi } from 'vitest';
import { BATCH_MAX_BYTES, ID_SWAP_LIMIT, PARENT_MISS_LIMIT } from './engine';
import { ALL, listDead, listPhotoNotices, SYNC_KEYS } from './outbox';
import { STORES, savePack, packWith, sessionWithSets, setData, setup, USER_A, uuid } from './testing/harness';

const S = uuid(100); // sessão
const sets = (n: number) => Array.from({ length: n }, (_, i) => uuid(1 + i));

describe.each(STORES)('motor de envio (%s)', (_, makeStore) => {
  describe('critério 1: gravação local e fila na mesma transação', () => {
    it('se a gravação da fila falha, a linha local também não fica', async () => {
      const { store, engine } = await setup(makeStore);
      const push = vi.spyOn(store.outbox, 'push').mockRejectedValueOnce(new Error('disco cheio'));
      await expect(engine.record('set', uuid(1), setData(S, 1))).rejects.toThrow('disco cheio');
      push.mockRestore();
      expect(await store.getRows('set')).toEqual([]);
      expect(await store.outbox.count()).toBe(0);
    });

    it('a rev sobe a cada gravação do mesmo id, e apagar enfileira deleted: true', async () => {
      const { store, engine } = await setup(makeStore);
      for (const reps of [5, 6, 7]) await engine.record('set', uuid(1), setData(S, 1, { reps }));
      expect(await store.getRows('set')).toEqual([{ id: uuid(1), rev: 3, data: setData(S, 1, { reps: 7 }) }]);
      await engine.record('set', uuid(1), setData(S, 1, { reps: 7 }), true);
      expect(await store.getRows('set')).toEqual([]);
      const [item] = await store.outbox.peek(ALL);
      expect(item).toMatchObject({ entity: 'set', id: uuid(1), rev: 4 });
      expect(JSON.parse(item!.payload)).toMatchObject({ deleted: true });
      // O mesmo id volta com rev maior, nunca com 1: o servidor não o trataria como antigo.
      await engine.record('set', uuid(1), setData(S, 1));
      expect((await store.getRows('set'))[0]?.rev).toBe(5);
    });
  });

  describe('critério 2: lotes', () => {
    it('100 itens saem num lote; 250 em 3 lotes (100, 100, 50), um depois do outro', async () => {
      const { engine, server } = await setup(makeStore);
      await sessionWithSets(engine, S, 99);
      await engine.flush();
      expect(server.batches.map((b) => b.length)).toEqual([100]);

      const other = await setup(makeStore);
      await sessionWithSets(other.engine, S, 249);
      const [a, b] = [other.engine.flush(), other.engine.flush()];
      expect(a).toBe(b); // chamadas ao mesmo tempo recebem o mesmo envio
      await a;
      expect(other.server.batches.map((batch) => batch.length)).toEqual([100, 100, 50]);
      expect(other.server.maxInFlight).toBe(1);
      expect(await other.store.outbox.count()).toBe(0);
    });

    it('lote acima de 450 000 bytes é dividido', async () => {
      const { engine, server } = await setup(makeStore);
      await engine.record('session', S, { note: 'x'.repeat(10) });
      for (let i = 0; i < 60; i++) await engine.record('set', uuid(1 + i), setData(S, i + 1, { big: 'y'.repeat(20_000) }));
      server.reject.clear();
      await engine.flush();
      for (const batch of server.batches) expect(JSON.stringify(batch).length).toBeLessThanOrEqual(BATCH_MAX_BYTES + 1_000);
      expect(server.batches.length).toBeGreaterThan(1);
    });

    it('413 divide o lote pela metade; um item sozinho com 413 vai para "precisa de atenção" e a linha local fica', async () => {
      const { engine, server, store } = await setup(makeStore);
      await sessionWithSets(engine, S, 39);
      server.maxOps = 25;
      server.tooLarge.add(uuid(7));
      await engine.flush();
      expect(server.live('set')).toHaveLength(38);
      expect(await listDead(store)).toEqual([expect.objectContaining({ id: uuid(7), reason: 'grande demais' })]);
      expect(await store.outbox.count()).toBe(0);
      expect((await store.getRows('set')).some(({ id }) => id === uuid(7))).toBe(true);
    });
  });

  describe('critério 3: cada resultado pela ação', () => {
    it('applied, duplicate e stale tiram da fila; clamped e supersededVersion também', async () => {
      const { engine, server, store } = await setup(makeStore);
      await sessionWithSets(engine, S, 2);
      server.records.set(`set:${uuid(1)}`, { entity: 'set', id: uuid(1), rev: 1, deleted: false, data: {} }); // duplicate
      server.records.set(`set:${uuid(2)}`, { entity: 'set', id: uuid(2), rev: 9, deleted: false, data: {} }); // stale
      server.tamper = (results) => results.map((r) => (r.result === 'applied' ? { ...r, clamped: true, supersededVersion: true } : r));
      const out = await engine.flush();
      expect(out).toMatchObject({ sent: 3, acked: 3, dead: 0 });
      expect(await store.outbox.count()).toBe(0);
      expect(await store.getRows('set')).toHaveLength(2); // o valor local nunca sai
    });

    it('resposta sem resultado para um seq, ou com outro id no mesmo seq, deixa o item na fila', async () => {
      const { engine, server, store } = await setup(makeStore);
      await sessionWithSets(engine, S, 2);
      server.tamper = (results) => results.flatMap((r) => (r.id === uuid(1) ? [] : r.id === uuid(2) ? [{ ...r, id: uuid(3) }] : [r]));
      await engine.flush();
      expect((await store.outbox.peek(ALL)).map(({ id }) => id)).toEqual([uuid(1), uuid(2)]);
    });

    it(`retry (PARENT_MISSING) soma contador próprio; ${PARENT_MISS_LIMIT} respostas seguidas vão para "precisa de atenção"; rede no meio não soma`, async () => {
      const { engine, server, store } = await setup(makeStore);
      await engine.record('set', uuid(1), setData(uuid(404), 1)); // a sessão não existe no servidor
      for (let i = 1; i < PARENT_MISS_LIMIT; i++) {
        server.script.push({ status: 'network' });
        await engine.flush({ force: true });
        await engine.flush({ force: true });
      }
      expect(await listDead(store)).toEqual([]);
      await engine.flush({ force: true });
      expect(await listDead(store)).toEqual([expect.objectContaining({ id: uuid(1), reason: 'PARENT_MISSING' })]);
      expect(server.opsWith(uuid(1))).toBe(PARENT_MISS_LIMIT + PARENT_MISS_LIMIT - 1);
      expect(await store.getRows('set')).toHaveLength(1);
    });

    it('depois de um retry, os irmãos do mesmo pai não vão no mesmo ciclo; outros itens seguem', async () => {
      const { engine, server, store } = await setup(makeStore);
      for (let i = 0; i < 101; i++) await engine.record('set', uuid(1 + i), setData(uuid(404), i + 1));
      await engine.record('session', S, { dayIndex: 1 });
      await engine.flush();
      expect(server.batches.map((b) => b.length)).toEqual([100, 1]);
      expect(server.batches[1]?.[0]?.entity).toBe('session');
      expect((await store.outbox.peek(ALL)).every(({ attempts }) => attempts === 0)).toBe(true);
    });

    it('give_up (VALIDATION, PERMISSION, DUPLICATE_RESULT) vai para "precisa de atenção", guarda o código e mantém a linha local', async () => {
      const { engine, server, store } = await setup(makeStore);
      await sessionWithSets(engine, S, 4);
      server.reject.set(uuid(1), 'VALIDATION').set(uuid(2), 'PERMISSION').set(uuid(3), 'DUPLICATE_RESULT');
      await engine.flush();
      expect((await listDead(store)).map(({ id, reason }) => [id, reason])).toEqual([
        [uuid(1), 'VALIDATION'], [uuid(2), 'PERMISSION'], [uuid(3), 'DUPLICATE_RESULT'],
      ]);
      expect(server.live('set').map(({ id }) => id)).toEqual([uuid(4)]); // os outros seguem
      expect((await store.getRows('set')).map(({ id }) => id).sort()).toEqual(sets(4));
      expect(await store.outbox.count()).toBe(0);
    });

    it('retry_after_update (ENTITY_UNSUPPORTED) fica na fila sem contar, mesmo depois de 20 respostas, e nunca vira morto', async () => {
      const { engine, server, store } = await setup(makeStore);
      await engine.record('wod_result', uuid(1), { score: 10 });
      await sessionWithSets(engine, S, 1, 2);
      server.unsupported.add('wod_result');
      for (let i = 0; i < 20; i++) await engine.flush({ force: true });
      expect(server.opsWith(uuid(1))).toBe(20);
      expect(await store.outbox.peek(ALL)).toEqual([expect.objectContaining({ id: uuid(1), attempts: 0, state: 'pending' })]);
      expect(await listDead(store)).toEqual([]);
      expect(server.live('set')).toHaveLength(1);
    });

    it('retry_after_consent com o pacote ainda "concedida": retém o item, baixa o pacote uma vez e os outros seguem', async () => {
      const { engine, server, store, refreshPack } = await setup(makeStore);
      await sessionWithSets(engine, S, 1);
      await engine.record('pain_alert', uuid(50), { sessionId: S, exerciseId: uuid(600), note: null });
      await sessionWithSets(engine, uuid(101), 1, 2);
      server.health = 'revoked'; // revogada em outro aparelho
      await engine.flush();
      expect(refreshPack).toHaveBeenCalledTimes(1);
      expect(server.live('set')).toHaveLength(2);
      for (let i = 0; i < 5; i++) await engine.flush({ force: true });
      expect(server.opsWith(uuid(50))).toBe(1); // retido até um pacote novo
      expect(refreshPack).toHaveBeenCalledTimes(1);
      expect(await store.outbox.peek(ALL)).toEqual([expect.objectContaining({ id: uuid(50), attempts: 0 })]);
      expect(await store.getRows('pain_alert')).toHaveLength(1);
      // O pacote novo mostra a autorização em vigor: o item sai uma vez.
      server.health = 'granted';
      await savePack(store, packWith({ health: 'granted' }), '"e2"');
      await engine.flush({ force: true });
      expect(server.live('pain_alert')).toHaveLength(1);
      expect(await store.outbox.count()).toBe(0);
    });
  });

  describe('critério 3a: itens retidos e aviso de foto', () => {
    it('100 alertas retidos (stale) no começo não travam a série; nada soma tentativa; com granted, os 100 saem', async () => {
      const { engine, server, store, refreshPack } = await setup(makeStore, { health: 'stale' });
      await store.transaction(async () => {
        for (let i = 0; i < 100; i++) {
          await store.putRow('pain_alert', uuid(200 + i), 1, { sessionId: S, exerciseId: uuid(600), note: null });
          await store.outbox.push({ entity: 'pain_alert', id: uuid(200 + i), rev: 1, payload: JSON.stringify({ deleted: false, data: { sessionId: S, exerciseId: uuid(600), note: null } }) });
        }
      });
      await engine.record('session', S, { dayIndex: 1 });
      await engine.flush();
      await engine.flush({ force: true });
      expect(server.batches.map((b) => b.map(({ entity }) => entity))).toEqual([['session']]);
      expect(refreshPack).not.toHaveBeenCalled();
      expect((await store.outbox.peek(ALL)).every(({ attempts }) => attempts === 0)).toBe(true);
      await savePack(store, packWith({ health: 'granted' }), '"e2"');
      await engine.flush({ force: true });
      expect(server.live('pain_alert')).toHaveLength(100);
      expect(await store.outbox.count()).toBe(0);
    });

    it('applied com photoDropped grava o aviso e tira o item da fila', async () => {
      const { engine, server, store } = await setup(makeStore);
      await sessionWithSets(engine, S, 1);
      server.tamper = (results) => results.map((r) => (r.entity === 'set' && r.result === 'applied' ? { ...r, photoDropped: true } : r));
      await engine.flush();
      expect(await listPhotoNotices(store)).toEqual([{ entity: 'set', id: uuid(1) }]);
      expect(await store.outbox.count()).toBe(0);
    });
  });

  describe('critério 3b: mesclagem', () => {
    it('5 gravações da mesma série viram 1 item com rev 5; regravar a sessão mantém o pai antes dos filhos', async () => {
      const { engine, server, store } = await setup(makeStore);
      await engine.record('session', S, { dayIndex: 1, finishedAt: null });
      for (let reps = 1; reps <= 5; reps++) await engine.record('set', uuid(1), setData(S, 1, { reps }));
      await engine.record('set', uuid(2), setData(S, 2));
      expect((await store.outbox.peek(ALL)).filter(({ id }) => id === uuid(1))).toEqual([expect.objectContaining({ rev: 5 })]);
      await engine.record('session', S, { dayIndex: 1, finishedAt: '2027-03-01T13:00:00.000Z' });
      expect((await store.outbox.peek(ALL)).map(({ entity }) => entity)).toEqual(['session', 'set', 'set']);
      await engine.flush();
      expect(server.live('session')).toHaveLength(1);
      expect(server.live('set').map(({ id, rev }) => [id, rev])).toEqual([[uuid(1), 5], [uuid(2), 1]]);
    });
  });

  describe('critério 3c: falha do servidor isolada (500 e 400)', () => {
    it('o item 57 derruba o servidor: depois de 3 falhas o lote se divide até isolá-lo; os outros 99 saem', async () => {
      const { engine, server, store } = await setup(makeStore);
      await sessionWithSets(engine, S, 99);
      const poison = (await store.outbox.peek(ALL))[56]!;
      server.poison.add(poison.id);
      expect((await engine.flush()).reason).toBe('backoff');
      expect((await engine.flush({ force: true })).reason).toBe('backoff');
      await engine.flush({ force: true });
      expect(await listDead(store)).toEqual([expect.objectContaining({ id: poison.id, reason: 'servidor' })]);
      expect(await store.outbox.count()).toBe(0);
      expect(server.live('session').length + server.live('set').length).toBe(99);
      expect((await store.getRows('set')).some(({ id }) => id === poison.id)).toBe(true);
    });

    it('servidor fora do ar: nenhum item vai para "precisa de atenção"', async () => {
      const { engine, server, store } = await setup(makeStore);
      await sessionWithSets(engine, S, 20);
      for (let i = 0; i < 40; i++) server.script.push({ status: 'server' });
      for (let i = 0; i < 6; i++) await engine.flush({ force: true });
      expect(await listDead(store)).toEqual([]);
      expect(await store.outbox.count()).toBe(21);
    });

    it('400 divide o lote na hora até isolar a operação com defeito', async () => {
      const { engine, server, store } = await setup(makeStore);
      await sessionWithSets(engine, S, 30);
      server.badFormat.add(uuid(12));
      await engine.flush();
      expect(await listDead(store)).toEqual([expect.objectContaining({ id: uuid(12), reason: 'formato' })]);
      expect(server.live('set')).toHaveLength(29);
      expect(await store.outbox.count()).toBe(0);
    });
  });

  describe('critério 4: retry_with_new_id (ID_CONFLICT)', () => {
    it('a sessão ganha id novo; as 3 séries e o alerta de dor apontam para ele, na ordem, sem perda', async () => {
      const { engine, server, store } = await setup(makeStore);
      const ids = await sessionWithSets(engine, S, 3);
      await engine.record('pain_alert', uuid(50), { sessionId: S, exerciseId: uuid(600), note: 'joelho' });
      server.idConflicts.set(S, 1);
      await engine.flush();
      const [session] = server.live('session');
      expect(session?.id).not.toBe(S);
      for (const id of ids) expect(server.records.get(`set:${id}`)?.data).toMatchObject({ sessionId: session?.id });
      expect(server.live('pain_alert')[0]?.data).toMatchObject({ sessionId: session?.id });
      expect(await store.outbox.count()).toBe(0);
      expect((await store.getRows('session')).map(({ id }) => id)).toEqual([session?.id]);
      expect((await store.getRows<{ sessionId: string }>('set')).every(({ data }) => data.sessionId === session?.id)).toBe(true);
      // Na fila, o pai foi antes dos filhos.
      expect(server.batches.at(-1)?.map(({ entity }) => entity)).toEqual(['session', 'set', 'set', 'set', 'pain_alert']);
    });

    it(`depois de ${ID_SWAP_LIMIT} trocas, o item vai para "precisa de atenção" com a linha local`, async () => {
      const { engine, server, store } = await setup(makeStore);
      await engine.record('wod_result', uuid(1), { score: 10 });
      server.tamper = (results) => results.map((r) => ({ ...r, result: 'rejected', code: 'ID_CONFLICT', action: 'retry_with_new_id' }) as typeof r);
      for (let i = 0; i <= ID_SWAP_LIMIT; i++) await engine.flush({ force: true });
      expect(await listDead(store)).toEqual([expect.objectContaining({ reason: 'id' })]);
      expect(await store.getRows('wod_result')).toHaveLength(1);
      expect(server.batches).toHaveLength(ID_SWAP_LIMIT + 1);
    });
  });

  describe('critério 5: rede, 5xx, 429 e 401', () => {
    it('30 falhas de rede seguidas: nada soma tentativa, nada morre, o recuo cresce até 5 min e force ignora a espera', async () => {
      const { engine, server, store, clock } = await setup(makeStore);
      await sessionWithSets(engine, S, 2);
      const delays: number[] = [];
      for (let i = 0; i < 30; i++) {
        server.script.push({ status: 'network' });
        expect((await engine.flush({ force: true })).reason).toBe('offline');
        const state = engine.getState();
        if (state.kind === 'offline') delays.push(state.nextTryAt - clock.now());
      }
      expect(delays.slice(0, 4)).toEqual([2_000, 4_000, 8_000, 16_000]);
      expect(delays.at(-1)).toBe(300_000);
      expect((await store.outbox.peek(ALL)).every(({ attempts, state }) => attempts === 0 && state === 'pending')).toBe(true);
      expect(await store.get(SYNC_KEYS.serverFails)).toBeNull();
      const before = server.batches.length;
      expect((await engine.flush()).reason).toBe('backoff');
      expect(server.batches.length).toBe(before);
    });

    it('5xx soma só o contador do servidor; 429 respeita retryAfterSec', async () => {
      const { engine, server, store, clock } = await setup(makeStore);
      await sessionWithSets(engine, S, 1);
      server.script.push({ status: 'server' });
      await engine.flush();
      expect(await store.get(SYNC_KEYS.serverFails)).toBe('1');
      expect(await store.get(SYNC_KEYS.netFails)).toBeNull();
      server.script.push({ status: 429, retryAfterSec: 30 });
      await engine.flush({ force: true });
      const state = engine.getState();
      expect(state.kind === 'offline' && state.nextTryAt - clock.now()).toBe(30_000);
      clock.advance(29_000);
      expect((await engine.flush()).reason).toBe('backoff');
      clock.advance(1_000);
      await engine.flush();
      expect(await store.outbox.count()).toBe(0);
    });

    it('401 põe o motor em needs-relogin e não apaga nada', async () => {
      const { engine, server, store } = await setup(makeStore);
      await sessionWithSets(engine, S, 2);
      server.script.push({ status: 401 });
      expect((await engine.flush()).reason).toBe('relogin');
      expect(engine.getState()).toEqual({ kind: 'needs-relogin' });
      expect(await store.outbox.count()).toBe(3);
      expect(await store.getRows('set')).toHaveLength(2);
      expect((await engine.flush({ force: true })).reason).toBe('relogin');
      expect(server.batches).toHaveLength(1);
    });
  });

  describe('critério 6: resposta perdida', () => {
    it.each(['server-after-apply', 'network-after-apply'] as const)('o servidor aplica e responde %s: o reenvio recebe duplicate e nada duplica', async (status) => {
      const { engine, server, store } = await setup(makeStore);
      await sessionWithSets(engine, S, 20);
      server.script.push({ status });
      await engine.flush();
      expect(await store.outbox.count()).toBe(21);
      await engine.flush({ force: true });
      expect(await store.outbox.count()).toBe(0);
      expect(server.duplicatesApplied()).toBe(0);
      expect(server.live('set')).toHaveLength(20);
    });
  });

  describe('critério 8b: dono da fila', () => {
    it('outro usuário na sessão: flush devolve relogin e não chama a rota', async () => {
      const { engine, server, setUser } = await setup(makeStore);
      await sessionWithSets(engine, S, 3);
      setUser('aluno-b');
      expect(await engine.flush({ force: true })).toMatchObject({ sent: 0, reason: 'relogin' });
      setUser(null);
      expect(await engine.flush({ force: true })).toMatchObject({ sent: 0, reason: 'relogin' });
      expect(server.batches).toHaveLength(0);
      setUser(USER_A);
      await engine.flush();
      expect(server.batches).toHaveLength(1);
    });

    it('depois de stop, flush não envia; flushOnce envia uma última vez', async () => {
      const { engine, server } = await setup(makeStore);
      await sessionWithSets(engine, S, 1);
      await engine.stop();
      expect((await engine.flush()).reason).toBe('done');
      expect(server.batches).toHaveLength(0);
      await engine.flushOnce({ force: true });
      expect(server.batches).toHaveLength(1);
    });
  });
});

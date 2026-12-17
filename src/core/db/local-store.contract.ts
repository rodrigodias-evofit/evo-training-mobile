import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LocalStore, NewOutboxItem } from './local-store';

const item = (id: string, rev = 1): NewOutboxItem => ({ entity: 'set', id, rev, payload: JSON.stringify({ id }) });

/** As mesmas asserções para toda implementação de `LocalStore`. `make` devolve um banco novo e fechado. */
export function localStoreContract(name: string, make: () => Promise<LocalStore>) {
  describe(`LocalStore: ${name}`, () => {
    let store: LocalStore;

    beforeEach(async () => {
      store = await make();
      await store.open('aluno-a');
    });
    afterEach(() => store.close());

    it('kv: put, get, del', async () => {
      expect(await store.get('k')).toBeNull();
      await store.put('k', 'um');
      await store.put('k', 'dois');
      expect(await store.get('k')).toBe('dois');
      await store.del('k');
      expect(await store.get('k')).toBeNull();
    });

    it('rows: putRow substitui por (entity, id) e guarda rev', async () => {
      await store.putRow('set', 'b', 1, { loadKg: 80 });
      await store.putRow('set', 'a', 1, { loadKg: 60 });
      await store.putRow('session', 'b', 7, { note: 'outra entidade' });
      await store.putRow('set', 'b', 2, { loadKg: 82.5 });
      expect(await store.getRows('set')).toEqual([
        { id: 'a', rev: 1, data: { loadKg: 60 } },
        { id: 'b', rev: 2, data: { loadKg: 82.5 } },
      ]);
      await store.delRow('set', 'b');
      expect(await store.getRows('set')).toEqual([{ id: 'a', rev: 1, data: { loadKg: 60 } }]);
      expect(await store.getRows('session')).toHaveLength(1);
    });

    it('rows: o dado lido é uma cópia', async () => {
      const data = { loadKg: 80 };
      await store.putRow('set', 'a', 1, data);
      data.loadKg = 0;
      const [first] = await store.getRows<{ loadKg: number }>('set');
      first!.data.loadKg = 1;
      expect(await store.getRows('set')).toEqual([{ id: 'a', rev: 1, data: { loadKg: 80 } }]);
    });

    it('outbox: seq cresce, peek respeita a ordem e o limite, ack remove', async () => {
      const first = await store.outbox.push(item('a'));
      const second = await store.outbox.push(item('b'));
      const third = await store.outbox.push(item('c', 4));
      expect(second).toBeGreaterThan(first);
      expect(third).toBeGreaterThan(second);
      expect((await store.outbox.peek(2)).map((i) => i.id)).toEqual(['a', 'b']);

      await store.outbox.ack([first, third]);
      await store.outbox.ack([]);
      expect((await store.outbox.peek(10)).map((i) => i.seq)).toEqual([second]);
      expect(await store.outbox.count()).toBe(1);

      // O número de um item removido não volta: a API usa `seq` para casar a resposta com o item.
      expect(await store.outbox.push(item('d'))).toBeGreaterThan(third);
      expect((await store.outbox.peek(10))[1]).toEqual({
        ...item('d'), seq: expect.any(Number), attempts: 0, lastError: null, state: 'pending',
      });
    });

    it('outbox: markDead tira da fila de pendentes e count não o conta', async () => {
      const first = await store.outbox.push(item('a'));
      const second = await store.outbox.push(item('b'));
      await store.outbox.bumpAttempt(second, 'NETWORK');
      await store.outbox.bumpAttempt(second, 'TIMEOUT');
      await store.outbox.markDead(first, 'VALIDATION');
      expect(await store.outbox.count()).toBe(1);
      expect(await store.outbox.peek(10)).toMatchObject([{ seq: second, attempts: 2, lastError: 'TIMEOUT', state: 'pending' }]);
    });

    it('transaction: erro dentro desfaz tudo (kv, rows e outbox)', async () => {
      await store.put('k', 'antes');
      await store.putRow('set', 'a', 1, { loadKg: 80 });
      const kept = await store.outbox.push(item('a'));

      await expect(
        store.transaction(async () => {
          await store.put('k', 'depois');
          await store.putRow('set', 'a', 2, { loadKg: 100 });
          await store.outbox.ack([kept]);
          await store.outbox.push(item('b'));
          throw new Error('falha simulada');
        }),
      ).rejects.toThrow('falha simulada');

      expect(await store.get('k')).toBe('antes');
      expect(await store.getRows('set')).toEqual([{ id: 'a', rev: 1, data: { loadKg: 80 } }]);
      expect((await store.outbox.peek(10)).map((i) => i.seq)).toEqual([kept]);

      expect(await store.transaction(async () => { await store.put('k', 'depois'); return 42; })).toBe(42);
      expect(await store.get('k')).toBe('depois');
    });

    it('transaction: duas ao mesmo tempo não se misturam', async () => {
      const failing = store.transaction(async () => {
        await store.put('ruim', '1');
        await new Promise((resolve) => setTimeout(resolve, 5));
        throw new Error('falha simulada');
      });
      const good = store.transaction(() => store.put('bom', '1'));
      await expect(failing).rejects.toThrow('falha simulada');
      await good;
      expect(await store.get('ruim')).toBeNull();
      expect(await store.get('bom')).toBe('1');
    });

    it('wipe: apaga kv, rows e outbox', async () => {
      await store.put('k', 'v');
      await store.putRow('set', 'a', 1, {});
      await store.outbox.markDead(await store.outbox.push(item('a')), 'VALIDATION');
      await store.outbox.push(item('b'));
      await store.wipe();
      expect(await store.get('k')).toBeNull();
      expect(await store.getRows('set')).toEqual([]);
      expect(await store.outbox.peek(10)).toEqual([]);
      expect(await store.outbox.count()).toBe(0);
    });

    it('open de outro userId usa dados separados', async () => {
      await store.put('k', 'do aluno a');
      await store.putRow('set', 'a', 1, {});
      await store.outbox.push(item('a'));

      await store.open('aluno-b'); // sem `close` antes: trocar de usuário também fecha o anterior
      expect(await store.get('k')).toBeNull();
      expect(await store.getRows('set')).toEqual([]);
      expect(await store.outbox.count()).toBe(0);
      await store.put('k', 'do aluno b');
      await store.wipe();

      await store.close();
      await store.open('aluno-a');
      expect(await store.get('k')).toBe('do aluno a');
      expect(await store.getRows('set')).toHaveLength(1);
      expect(await store.outbox.count()).toBe(1);
    });

    it('sem usuário aberto, nada é lido nem gravado', async () => {
      await store.close();
      await expect(store.get('k')).rejects.toThrow('LOCAL_STORE_CLOSED');
      await expect(store.put('k', 'v')).rejects.toThrow('LOCAL_STORE_CLOSED');
      await expect(store.open('')).rejects.toThrow('LOCAL_STORE_USER_REQUIRED');
    });
  });
}

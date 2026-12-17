import { describe, expect, it, vi } from 'vitest';
import { MemoryVault } from '@/core/auth/token-vault';
import { SYNC_KEYS } from '@/core/sync/outbox';
import { sessionWithSets, setData, setup, STORES, uuid } from '@/core/sync/testing/harness';
import { confirmLogout, logoutQuestion, ownerOnLogin, prepareLogout } from './logout-guard';

const S = uuid(100);

describe.each(STORES)('saída da conta (%s)', (_, makeStore) => {
  it('critério 8: antes de perguntar, tenta enviar; sem pendências sai direto', async () => {
    const { engine, store, server } = await setup(makeStore);
    await sessionWithSets(engine, S, 2);
    const counts = await prepareLogout({ engine, store });
    expect(server.batches).toHaveLength(1);
    expect(counts).toEqual({ pending: 0, dead: 0 });
    expect(logoutQuestion(counts)).toBeNull();
  });

  it('critério 8: com 3 pendentes (ou 1 morto) pergunta; só "Sair mesmo assim" apaga', async () => {
    const { engine, store, server } = await setup(makeStore);
    await sessionWithSets(engine, S, 2);
    server.script.push({ status: 'network' });
    const counts = await prepareLogout({ engine, store });
    expect(counts).toEqual({ pending: 3, dead: 0 });
    expect(logoutQuestion(counts)).toBe('Você tem 3 registros que ainda não foram enviados. Se sair agora, eles serão perdidos.');
    expect(logoutQuestion({ pending: 0, dead: 1 })).toContain('1 registros');
    // "Voltar": nada muda.
    expect(await store.outbox.count()).toBe(3);
    const vault = new MemoryVault();
    await vault.set('token');
    await confirmLogout({ store, vault });
    expect(await store.outbox.count()).toBe(0);
    expect(await vault.get()).toBeNull();
  });

  it('critério 8: 401 AUTH_SESSION_REVOKED não apaga nada', async () => {
    const { engine, store, server } = await setup(makeStore);
    await sessionWithSets(engine, S, 2);
    server.script.push({ status: 401 });
    await engine.flush();
    expect(await store.outbox.count()).toBe(3);
    expect(await store.getRows('set')).toHaveLength(2);
  });

  it('critério 8: entrar com outro usuário num banco com dono pergunta antes de wipe()', async () => {
    const { store } = await setup(makeStore);
    expect(await ownerOnLogin(store, 'aluno-a')).toBe('same');
    expect(await ownerOnLogin(store, 'aluno-b')).toBe('other');
    await store.wipe();
    expect(await ownerOnLogin(store, 'aluno-b')).toBe('empty');
  });

  it('critério 8b: com envio em curso, prepareLogout espera o envio terminar e cancela os temporizadores antes do wipe', async () => {
    const { engine, store, server } = await setup(makeStore);
    await sessionWithSets(engine, S, 3);
    let release = () => undefined as void;
    const original = server.postBatch.bind(server);
    const order: string[] = [];
    server.postBatch = async (body) => {
      order.push('envio começou');
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      const answer = await original(body);
      order.push('envio terminou');
      return answer;
    };
    const sending = engine.flush();
    await vi.waitFor(() => expect(order).toEqual(['envio começou']));
    const timer = vi.fn();
    engine.schedule(timer, 10);
    const logout = prepareLogout({ engine, store }).then(() => order.push('pronto para apagar'));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(order).toEqual(['envio começou']);
    release();
    await sending;
    await logout;
    expect(order).toEqual(['envio começou', 'envio terminou', 'pronto para apagar']);
    expect(timer).not.toHaveBeenCalled();
  });

  it('critério 8b: A sai com "Sair mesmo assim" e B entra: o servidor não recebe nada de A', async () => {
    const { engine, store, server, setUser } = await setup(makeStore);
    await engine.record('set', uuid(1), setData(S, 1));
    await engine.record('set', uuid(2), setData(S, 2));
    await engine.record('set', uuid(3), setData(S, 3));
    server.script.push({ status: 'network' });
    await prepareLogout({ engine, store }); // a última tentativa falha sem internet
    const before = server.batches.length;
    await confirmLogout({ store, vault: new MemoryVault() });
    setUser('aluno-b');
    await store.transaction(() => store.put(SYNC_KEYS.owner, 'aluno-b'));
    await engine.flushOnce({ force: true });
    expect(server.batches).toHaveLength(before);
    expect(server.live('set')).toEqual([]);
  });
});

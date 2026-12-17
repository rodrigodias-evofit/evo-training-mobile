import { describe, expect, it } from 'vitest';
import { packWith, setup, STORES, uuid } from '@/core/sync/testing/harness';
import { PAIN_SAFETY_TEXT, reportPain } from './pain';

const TEXT = 'Pare o exercício e fale direto com o seu treinador. Se a dor continuar, procure atendimento de saúde.';
const input = { sessionId: uuid(100), exerciseId: uuid(600), note: 'joelho' };

describe.each(STORES)('dor (%s)', (_, makeStore) => {
  it.each(['stale', 'revoked', 'declined', 'none'] as const)('critério 9: com health = %s nada vai para o banco nem para a fila', async (health) => {
    const { engine, store } = await setup(makeStore, { health });
    const result = await reportPain({ engine, pack: packWith({ health }) }, input);
    expect(result).toEqual({ stored: false, message: TEXT });
    expect(await store.outbox.count()).toBe(0);
    expect(await store.getRows('pain_alert')).toEqual([]);
  });

  it('critério 9: sem pacote, nada é gravado', async () => {
    const { engine, store } = await setup(makeStore);
    expect((await reportPain({ engine, pack: null }, input)).stored).toBe(false);
    expect(await store.outbox.count()).toBe(0);
  });

  it('critério 9: com granted, grava o alerta e enfileira; a mensagem de segurança vem igual', async () => {
    const { engine, store } = await setup(makeStore);
    const result = await reportPain({ engine, pack: packWith({ health: 'granted' }) }, input);
    expect(result).toEqual({ stored: true, message: PAIN_SAFETY_TEXT });
    expect(PAIN_SAFETY_TEXT).toBe(TEXT);
    expect(await store.getRows('pain_alert')).toEqual([expect.objectContaining({ data: { sessionId: uuid(100), exerciseId: uuid(600), note: 'joelho' } })]);
    expect(await store.outbox.count()).toBe(1);
  });
});

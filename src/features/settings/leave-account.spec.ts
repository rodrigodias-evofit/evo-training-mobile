import { render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '@/api/client';
import { messages } from '@/core/i18n/messages.pt-BR';
import { SYNC_KEYS } from '@/core/sync/outbox';
import { sessionWithSets, setup, STORES, uuid } from '@/core/sync/testing/harness';
import { createLeaveFlow } from '@/features/training';
import { API, press } from '@/test/screen';
import { server as msw } from '@/test/setup';
import { DevicesScreen } from './devices-screen';

vi.mock('expo-file-system', () => ({ File: class {}, Paths: {} }));
vi.mock('expo-router', () => ({ useFocusEffect: () => undefined })); // o índice do treino exporta um gancho de foco da navegação
vi.mock('expo-sharing', () => ({ isAvailableAsync: async () => false, shareAsync: async () => undefined }));

// Caso 1 da ligação das telas: "Encerrar este aparelho" com e sem registros por enviar.
const t = messages.training.logout;
const CURRENT = { id: uuid(1), client: 'mobile', deviceLabel: 'Aparelho Exemplo', lastUsedAt: '2026-12-17T17:32:00.000Z', current: true };
const endThisDevice = () => screen.findByRole('button', { name: messages.devices.endLabel(messages.devices.current.toLowerCase()) });

describe.each(STORES)('sair da conta pela tela de aparelhos (%s)', (_, makeStore) => {
  let client: ApiClient;
  beforeEach(() => {
    client = createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' });
    msw.use(http.get(`${API}/v1/me/sessions`, () => HttpResponse.json([CURRENT])));
  });

  async function open() {
    const h = await setup(makeStore);
    const signOut = vi.fn(async () => undefined);
    const restart = vi.fn();
    const flow = createLeaveFlow({ store: h.store, engine: h.engine, signOut, restart });
    render(createElement(DevicesScreen, { client, onEndCurrent: flow.leave, checkLeave: flow.check, onStay: flow.stay, onConsent: vi.fn() }));
    return { ...h, signOut, restart };
  }

  it('sem registro por enviar: sai direto, sem pergunta, e apaga o banco local e o token', async () => {
    const { engine, store, server, signOut } = await open();
    await sessionWithSets(engine, uuid(100), 2);
    press(await endThisDevice());
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(server.live('set')).toHaveLength(2); // a última tentativa enviou tudo antes da saída
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(await store.getRows('set')).toEqual([]);
    expect(await store.get(SYNC_KEYS.owner)).toBeNull();
  });

  it('com registros por enviar: pergunta; "Ficar" não apaga nada e religa o envio; só "Sair mesmo assim" apaga', async () => {
    const { engine, store, server, signOut, restart } = await open();
    await sessionWithSets(engine, uuid(100), 2);
    server.script.push({ status: 'network' });
    press(await endThisDevice());
    const question = await screen.findByRole('alertdialog');
    expect(question.textContent).toContain(t.question(3));

    press(screen.getByRole('button', { name: t.stay }));
    expect(restart).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(signOut).not.toHaveBeenCalled();
    expect(await store.outbox.count()).toBe(3);
    expect(await store.getRows('set')).toHaveLength(2);

    server.script.push({ status: 'network' });
    press(await endThisDevice());
    press(await screen.findByRole('button', { name: t.leave }));
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(await store.outbox.count()).toBe(0);
    expect(await store.getRows('set')).toEqual([]);
  });
});

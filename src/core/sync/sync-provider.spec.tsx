import { act, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement, useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '@/api/client';
import { MemoryStore } from '@/core/db/memory-store';
import { API } from '@/test/screen';
import { server } from '@/test/setup';
import { startSyncLoop } from './network';
import { SyncProvider, useSync, type SyncValue } from './sync-provider';
import { packWith, savePack } from './testing/harness';

// L-131: o pacote pedido com rede e respondido depois do aviso `offline` do navegador não pode gravar "online" por cima do aviso.
// No GitHub, o e2e `e2e/meals.spec.ts` (critério 17) falhou assim: a refeição nova não mostrou o aviso de foto sem internet.

const A = 'aluno-a';
const OLD = '2027-03-01T12:00:00.000Z';
const NEW = '2027-03-02T12:00:00.000Z';
type Reply = 'ok' | 'down';

/** Cada leitura do pacote espera a resposta que o teste liberar, na ordem dos pedidos. */
let replies: ((reply: Reply) => void)[];
let client: ApiClient;
let store: MemoryStore;
/** O último valor de `useSync()` que a tela viu. */
const latest: { sync: SyncValue | null } = { sync: null };

function Probe() {
  const sync = useSync();
  useEffect(() => void (latest.sync = sync));
  const text = sync ? `${sync.online ? 'online' : 'offline'} ${sync.pack?.generatedAt ?? '-'}` : 'montando';
  return createElement('span', { 'data-testid': 'rede' }, text);
}
const shown = () => screen.getByTestId('rede').textContent;
const mount = () => render(createElement(SyncProvider, { client, store, userId: A, isCurrentUser: () => true }, createElement(Probe)));
const asked = (n: number) => waitFor(() => expect(replies).toHaveLength(n));
const answer = (n: number, reply: Reply) => act(async () => void replies[n - 1]?.(reply));
/** Deixa terminar o que ainda corre depois da resposta (o `reload` e o envio que o `refresh` dispara). */
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
const browserSays = (event: 'online' | 'offline') => act(async () => void window.dispatchEvent(new Event(event)));

describe('SyncProvider: estado de rede com resposta atrasada (L-131)', () => {
  beforeEach(async () => {
    replies = [];
    latest.sync = null;
    client = createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' });
    store = new MemoryStore();
    await store.open(A);
    await savePack(store, packWith({ generatedAt: OLD }));
    server.use(
      http.get(`${API}/v1/athletes/me/offline-pack`, async () => {
        const reply = await new Promise<Reply>((resolve) => replies.push(resolve));
        return reply === 'ok' ? HttpResponse.json(packWith({ generatedAt: NEW }), { headers: { ETag: '"p2"' } }) : HttpResponse.error();
      }),
      http.get(`${API}/healthz`, () => HttpResponse.error()),
      http.post(`${API}/v1/sync/batch`, () => HttpResponse.error()),
    );
  });

  it('o aviso offline chega com o pacote a caminho: a resposta com sucesso não volta para online', async () => {
    mount();
    await asked(1);
    expect(shown()).toBe(`online ${OLD}`);

    await browserSays('offline');
    expect(shown()).toBe(`offline ${OLD}`);

    await answer(1, 'ok');
    // O pacote novo foi gravado e lido de novo: a resposta já passou pelo `refresh`.
    await waitFor(() => expect(shown()).toBe(`offline ${NEW}`));
    await settle();
    expect(shown()).toBe(`offline ${NEW}`);
  });

  it('sem aviso no meio, a resposta com sucesso deixa online', async () => {
    mount();
    await asked(1);
    await answer(1, 'down');
    await waitFor(() => expect(shown()).toBe(`offline ${OLD}`));

    let done: Promise<unknown> = Promise.resolve();
    await act(async () => void (done = latest.sync!.refresh()));
    await asked(2);
    expect(shown()).toBe(`offline ${OLD}`);
    await answer(2, 'ok');
    await act(async () => void (await done));
    expect(shown()).toBe(`online ${NEW}`);
  });

  it('o aviso online chega depois do offline: a falha do pedido antigo não desfaz o aviso mais novo', async () => {
    mount();
    await asked(1);
    await browserSays('offline');
    await browserSays('online');
    expect(shown()).toBe(`online ${OLD}`);
    await answer(1, 'down');
    await settle();
    expect(shown()).toBe(`online ${OLD}`);
  });
});

describe('startSyncLoop: consulta ao /healthz atrasada (L-131)', () => {
  it('a consulta feita com rede e respondida depois do aviso offline não avisa online', async () => {
    const timers: (() => void)[] = [];
    let pings = 0;
    let pong: (ok: boolean) => void = () => undefined;
    const onNetwork = vi.fn();
    const stop = startSyncLoop({
      schedule: (fn) => void timers.push(fn),
      hasPending: async () => true,
      ping: () => new Promise<boolean>((resolve) => ((pings += 1), (pong = resolve))),
      flush: vi.fn(),
      onForeground: vi.fn(),
      onNetwork,
    });
    try {
      timers.shift()?.();
      await vi.waitFor(() => expect(pings).toBe(1));
      window.dispatchEvent(new Event('offline'));
      pong(true);
      await vi.waitFor(() => expect(timers).toHaveLength(1));
      expect(onNetwork.mock.calls).toEqual([[false, 'event']]);

      // Sem aviso no meio, a resposta da consulta vale.
      timers.shift()?.();
      await vi.waitFor(() => expect(pings).toBe(2));
      pong(true);
      await vi.waitFor(() => expect(timers).toHaveLength(1));
      expect(onNetwork.mock.calls).toEqual([[false, 'event'], [true, 'ping']]);
    } finally {
      stop();
    }
  });
});

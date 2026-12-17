import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '@/api/client';
import { AuthService } from '@/core/auth/auth-service';
import { MemorySessionRecord } from '@/core/auth/session-record';
import { MemoryVault } from '@/core/auth/token-vault';
import { MemoryStore } from '@/core/db/memory-store';
import { messages } from '@/core/i18n/messages.pt-BR';
import { SYNC_KEYS } from '@/core/sync/outbox';
import { server } from '@/test/setup';
import { LoginScreen } from './login-screen';

// Caso 3 da ligação das telas: entrar num aparelho que guarda registros de outra conta.
const API = 'http://api.test';
const roles = { admin: false, coach: false, athlete: true };
const A = '00000000-0000-7000-8000-00000000000a';
const B = '00000000-0000-7000-8000-00000000000b';
const userOf = (id: string, email: string) => ({ id, name: 'Aluno Exemplo', email, roles });
const team = { name: 'Equipe Exemplo', accentHex: null };

describe('entrada com registros de outra conta no aparelho', () => {
  let vault: MemoryVault;
  let record: MemorySessionRecord;
  let store: MemoryStore;
  let auth: AuthService;
  const tokensSeen: (string | null)[] = [];

  beforeEach(async () => {
    tokensSeen.length = 0;
    vault = new MemoryVault();
    record = new MemorySessionRecord();
    store = new MemoryStore();
    // A sessão de A acabou pela API: o banco de A ficou com 1 registro por enviar.
    await store.open(A);
    await store.transaction(async () => {
      await store.put(SYNC_KEYS.owner, A);
      await store.outbox.push({ entity: 'set', id: '00000000-0000-7000-8000-000000000101', rev: 1, payload: '{}' });
    });
    await record.set({ userId: A, ended: true });
    auth = new AuthService({ vault, record, store, client: createApiClient({ baseUrl: API, getToken: () => vault.get() }) });
    server.use(
      http.post(`${API}/v1/auth/login`, async ({ request }) => {
        const { email } = (await request.json()) as { email: string };
        const user = email.startsWith('a') ? userOf(A, email) : userOf(B, email);
        return HttpResponse.json({ token: `token-${user.id}`, user, team });
      }),
      http.get(`${API}/v1/me`, ({ request }) => {
        const token = request.headers.get('Authorization');
        tokensSeen.push(token);
        const user = token?.endsWith(A) ? userOf(A, 'a@exemplo.test') : userOf(B, 'b@exemplo.test');
        return HttpResponse.json({ user, roles, team, termsPending: [] });
      }),
      http.post(`${API}/v1/auth/logout`, () => new HttpResponse(null, { status: 204 })),
      http.post(`${API}/v1/sync/batch`, ({ request }) => {
        tokensSeen.push(request.headers.get('Authorization'));
        return HttpResponse.json({ results: [] });
      }),
    );
    render(createElement(LoginScreen, { login: (mail, secret, confirmOther) => auth.login(mail, secret, confirmOther), onForgot: vi.fn(), onInvite: vi.fn() }));
  });

  function signIn(email: string) {
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: email } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'senha-de-teste-10' } });
    fireEvent.click(screen.getByRole('button', { name: messages.login.submit }));
  }
  const pendingOfA = async () => {
    await store.open(A);
    return store.outbox.count();
  };

  it('outra conta: a tela pergunta; "Cancelar" cancela a entrada e nada é apagado nem enviado com o token novo', async () => {
    signIn('b@exemplo.test');
    expect((await screen.findByRole('alertdialog')).textContent).toContain(messages.login.otherAccount);
    fireEvent.click(screen.getByRole('button', { name: messages.login.otherAccountNo }));
    expect(await screen.findByText(messages.login.cancelled)).toBeTruthy();
    expect(auth.getState().status).not.toBe('signedIn');
    expect(await vault.get()).toBeNull();
    expect(tokensSeen).toEqual([]); // nenhuma leitura nem envio com o token de B
    expect(await pendingOfA()).toBe(1);
  });

  it('outra conta: "Apagar e entrar" apaga o banco de A e entra como B', async () => {
    signIn('b@exemplo.test');
    fireEvent.click(await screen.findByRole('button', { name: messages.login.otherAccountYes }));
    await waitFor(() => expect(auth.getState().status).toBe('signedIn'));
    expect(await pendingOfA()).toBe(0);
  });

  it('mesma conta: entra sem pergunta e o registro continua na fila', async () => {
    signIn('a@exemplo.test');
    await waitFor(() => expect(auth.getState().status).toBe('signedIn'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(await store.outbox.count()).toBe(1);
  });
});

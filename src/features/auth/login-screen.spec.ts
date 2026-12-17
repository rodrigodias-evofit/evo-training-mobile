import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '@/api/client';
import { StateConsentNeeded, StateEmpty, StateError, StateForbidden, StateLoading, StateOffline } from '@/components/states';
import { MemoryVault } from '@/core/auth/token-vault';
import { messages } from '@/core/i18n/messages.pt-BR';
import { server } from '@/test/setup';
import { LoginScreen } from './login-screen';

const API = 'http://api.test';
const TOKEN = 'token-de-teste';
const minHeight = (element: Element) => Number.parseFloat(getComputedStyle(element).minHeight);

describe('tela de login', () => {
  let vault: MemoryVault;
  const onSignedIn = vi.fn();
  const email = () => screen.getByLabelText<HTMLInputElement>('E-mail');
  const password = () => screen.getByLabelText<HTMLInputElement>('Senha');
  const button = () => screen.getByRole('button', { name: 'Entrar' });

  beforeEach(() => {
    vault = new MemoryVault();
    onSignedIn.mockReset();
    render(createElement(LoginScreen, { vault, onSignedIn, client: createApiClient({ baseUrl: API, getToken: () => vault.get() }) }));
  });

  function fillAndSubmit() {
    fireEvent.change(email(), { target: { value: 'aluno@exemplo.test' } });
    fireEvent.change(password(), { target: { value: 'senha-de-teste-10' } });
    fireEvent.click(button());
  }

  it('todo campo tem rótulo e todo alvo de toque tem pelo menos 44 pontos', () => {
    expect(document.querySelectorAll('input')).toHaveLength(2);
    expect(password().type).toBe('password');
    for (const element of [email(), password(), button()]) expect(minHeight(element)).toBeGreaterThanOrEqual(44);
  });

  it('login correto envia client=mobile, guarda o token no vault e só então sai da tela', async () => {
    let body: unknown;
    server.use(http.post(`${API}/v1/auth/login`, async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ token: TOKEN, user: { id: '1', name: 'Aluno Exemplo', email: 'aluno@exemplo.test', roles: { admin: false, coach: false, athlete: true } }, team: { name: 'Equipe Exemplo' } });
    }));
    let stored: Promise<string | null> | undefined;
    onSignedIn.mockImplementation(() => { stored = vault.get(); });
    fillAndSubmit();
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledOnce());
    expect(await stored).toBe(TOKEN);
    expect(body).toEqual({ email: 'aluno@exemplo.test', password: 'senha-de-teste-10', client: 'mobile' });
    expect(document.documentElement.outerHTML).not.toContain(TOKEN);
  });

  it('401 mostra o erro, mantém o e-mail e não guarda nada', async () => {
    server.use(http.post(`${API}/v1/auth/login`, () => HttpResponse.json({ error: { code: 'AUTH_INVALID_CREDENTIALS', message: '', requestId: 'r' } }, { status: 401 })));
    fillAndSubmit();
    expect((await screen.findByRole('alert')).textContent).toBe('E-mail ou senha incorretos.');
    expect(email().value).toBe('aluno@exemplo.test');
    expect(await vault.get()).toBeNull();
    expect(onSignedIn).not.toHaveBeenCalled();
  });

  it('erro do servidor, falta de rede e falha do vault mostram o erro geral e não saem da tela', async () => {
    const fail = async () => {
      fireEvent.click(button());
      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(messages.state.error));
      await waitFor(() => expect(button().getAttribute('aria-busy')).not.toBe('true'));
    };
    fireEvent.change(email(), { target: { value: 'aluno@exemplo.test' } });
    fireEvent.change(password(), { target: { value: 'senha-de-teste-10' } });
    server.use(http.post(`${API}/v1/auth/login`, () => HttpResponse.json({}, { status: 500 })));
    await fail();
    server.use(http.post(`${API}/v1/auth/login`, () => HttpResponse.error()));
    await fail();
    server.use(http.post(`${API}/v1/auth/login`, () => HttpResponse.json({ token: TOKEN })));
    vi.spyOn(vault, 'set').mockRejectedValue(new Error('cofre indisponível'));
    await fail();
    expect(onSignedIn).not.toHaveBeenCalled();
  });

  it('campo vazio pede o preenchimento sem chamar a API', async () => {
    fireEvent.click(button());
    expect((await screen.findByRole('alert')).textContent).toBe(messages.login.required);
  });
});

describe('os seis estados de tela', () => {
  const onPress = vi.fn();
  const consent = { missing: 'registro de saúde', unlocks: 'Você passa a registrar refeições.', unchanged: 'O treino continua igual.', onGo: onPress };
  const cases: [string, ReactElement, 'status' | 'alert', string, string | null][] = [
    ['vazio', createElement(StateEmpty, { title: messages.today.emptyTitle, description: messages.today.emptyHelp }), 'status', 'Nenhuma semana publicada.', null],
    ['carregando', createElement(StateLoading), 'status', 'Carregando…', null],
    ['carregando devagar', createElement(StateLoading, { slow: true, onRetry: onPress }), 'status', 'Está demorando. Você pode tentar de novo.', 'Tentar de novo'],
    ['erro', createElement(StateError, { onRetry: onPress }), 'alert', 'Não foi possível concluir. Tente de novo.', 'Tentar de novo'],
    ['sem internet', createElement(StateOffline, { keepsWorking: 'O treino baixado continua disponível.' }), 'status', 'Você está sem internet.', null],
    ['sem acesso', createElement(StateForbidden), 'alert', 'Você não tem acesso a esta tela.', null],
    ['falta autorização', createElement(StateConsentNeeded, consent), 'alert', 'Para continuar, ative a autorização: registro de saúde.', 'Ver autorização'],
  ];

  it.each(cases)('%s', (_, element, role, title, action) => {
    onPress.mockReset();
    render(element);
    expect(screen.getByRole(role).textContent).toContain(title);
    expect(screen.getByRole('heading').textContent).toBe(title);
    if (action === null) {
      expect(screen.queryByRole('button')).toBeNull();
      return;
    }
    const button = screen.getByRole('button', { name: action });
    expect(minHeight(button)).toBeGreaterThanOrEqual(44);
    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledOnce();
  });
});

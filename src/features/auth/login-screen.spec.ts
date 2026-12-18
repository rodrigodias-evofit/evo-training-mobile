import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '@/api/client';
import { StateConsentNeeded, StateEmpty, StateError, StateForbidden, StateLoading, StateOffline } from '@/components/states';
import { AuthService } from '@/core/auth/auth-service';
import { MemorySessionRecord } from '@/core/auth/session-record';
import { MemoryVault } from '@/core/auth/token-vault';
import { MemoryStore } from '@/core/db/memory-store';
import { messages } from '@/core/i18n/messages.pt-BR';
import { server } from '@/test/setup';
import { LoginScreen } from './login-screen';

const API = 'http://api.test';
const TOKEN = 'token-de-teste';
const roles = { admin: false, coach: false, athlete: true };
const user = { id: '00000000-0000-7000-8000-000000000001', name: 'Aluno Exemplo', email: 'aluno@exemplo.test', roles };
const team = { name: 'Equipe Exemplo', accentHex: null };
const refused = (code: string, status: number, retryAfterSec: number | null = null) =>
  HttpResponse.json({ error: { code, message: '', details: [], requestId: 'r', retryAfterSec } }, { status });
const minHeight = (element: Element) => Number.parseFloat(getComputedStyle(element).minHeight);

describe('tela de login', () => {
  let vault: MemoryVault;
  let auth: AuthService;
  const onForgot = vi.fn();
  const onInvite = vi.fn();
  const email = () => screen.getByLabelText<HTMLInputElement>('E-mail');
  const password = () => screen.getByLabelText<HTMLInputElement>('Senha');
  const button = () => screen.getByRole('button', { name: 'Entrar' });

  beforeEach(() => {
    vault = new MemoryVault();
    auth = new AuthService({
      vault, client: createApiClient({ baseUrl: API, getToken: () => vault.get() }), record: new MemorySessionRecord(), store: new MemoryStore(),
    });
    server.use(
      http.get(`${API}/v1/me`, () => HttpResponse.json({ user, roles, team, termsPending: [] })),
      http.post(`${API}/v1/auth/logout`, () => new HttpResponse(null, { status: 204 })),
    );
    render(createElement(LoginScreen, { login: (mail, secret) => auth.login(mail, secret), onForgot, onInvite }));
  });

  function fillAndSubmit() {
    fireEvent.change(email(), { target: { value: 'aluno@exemplo.test' } });
    fireEvent.change(password(), { target: { value: 'senha-de-teste-10' } });
    fireEvent.click(button());
  }

  it('todo campo tem rótulo e todo alvo de toque tem pelo menos 44 pontos', () => {
    expect(document.querySelectorAll('input')).toHaveLength(2);
    expect(password().type).toBe('password');
    for (const element of [email(), password(), ...screen.getAllByRole('button')]) expect(minHeight(element)).toBeGreaterThanOrEqual(44);
  });

  it('o botão Mostrar deixa ver a senha digitada e o Ocultar esconde de novo', () => {
    fireEvent.change(password(), { target: { value: 'senha-de-teste-10' } });
    expect(password().type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar: Senha' }));
    expect(password().type).toBe('text');
    expect(password().value).toBe('senha-de-teste-10');
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar: Senha' }));
    expect(password().type).toBe('password');
  });

  it('login correto envia client=mobile, guarda o token no vault e só então abre a sessão', async () => {
    let body: unknown;
    server.use(http.post(`${API}/v1/auth/login`, async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ token: TOKEN, user, team });
    }));
    let stored: Promise<string | null> | undefined;
    auth.subscribe(() => { stored ??= vault.get(); });
    fillAndSubmit();
    await waitFor(() => expect(auth.getState().status).toBe('signedIn'));
    expect(await stored).toBe(TOKEN);
    expect(body).toEqual({ email: 'aluno@exemplo.test', password: 'senha-de-teste-10', client: 'mobile' });
    expect(document.documentElement.outerHTML).not.toContain(TOKEN);
  });

  it.each([
    ['credencial errada', 'AUTH_INVALID_CREDENTIALS', 401, null, 'E-mail ou senha incorretos.'],
    ['e-mail travado', 'AUTH_INVALID_CREDENTIALS', 401, 899, 'E-mail ou senha incorretos. Tente de novo em 15 minutos.'],
    ['último minuto da trava', 'AUTH_INVALID_CREDENTIALS', 401, 60, 'E-mail ou senha incorretos. Tente de novo em 1 minuto.'],
    ['muitas chamadas', 'RATE_LIMITED', 429, 61, 'Muitas tentativas. Tente de novo em 2 minutos.'],
  ])('%s: mostra o erro, mantém o e-mail e não guarda nada', async (_, code, status, retryAfterSec, text) => {
    server.use(http.post(`${API}/v1/auth/login`, () => refused(code, status, retryAfterSec)));
    fillAndSubmit();
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(email().value).toBe('aluno@exemplo.test');
    expect(await vault.get()).toBeNull();
    expect(auth.getState().status).not.toBe('signedIn');
  });

  it('quem não é aluno recebe a explicação e não entra', async () => {
    const coach = { admin: false, coach: true, athlete: false };
    server.use(
      http.post(`${API}/v1/auth/login`, () => HttpResponse.json({ token: TOKEN, user: { ...user, roles: coach }, team })),
      http.get(`${API}/v1/me`, () => HttpResponse.json({ user: { ...user, roles: coach }, roles: coach, team, termsPending: [] })),
    );
    fillAndSubmit();
    expect((await screen.findByRole('alert')).textContent).toBe(messages.login.notAthlete);
    expect(await vault.get()).toBeNull();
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
    server.use(http.post(`${API}/v1/auth/login`, () => HttpResponse.json({ token: TOKEN, user, team })));
    vi.spyOn(vault, 'set').mockRejectedValue(new Error('cofre indisponível'));
    await fail();
    expect(auth.getState().status).not.toBe('signedIn');
  });

  it('campo vazio pede o preenchimento sem chamar a API', async () => {
    fireEvent.click(button());
    expect((await screen.findByRole('alert')).textContent).toBe(messages.login.required);
  });

  it('abre a redefinição de senha e o convite', () => {
    fireEvent.click(screen.getByRole('button', { name: 'Esqueci a senha' }));
    expect(onForgot).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Tenho um convite' }));
    expect(onInvite).toHaveBeenCalledOnce();
  });

  it('sessão encerrada pela API: a tela diz o motivo', () => {
    expect(screen.queryByText(messages.login.sessionEnded)).toBeNull();
    cleanup();
    render(createElement(LoginScreen, { login: vi.fn(), sessionEnded: true, onForgot, onInvite }));
    expect(screen.getByRole('status').textContent).toBe(messages.login.sessionEnded);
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

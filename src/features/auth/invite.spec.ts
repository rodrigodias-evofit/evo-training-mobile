import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import type { AcceptResult, InviteAnswer } from '@/core/auth/auth-service';
import { SLOW_AFTER_MS } from '@/components/request';
import { maskDate } from '@/core/i18n/input';
import { messages } from '@/core/i18n/messages.pt-BR';
import { server } from '@/test/setup';
import { isAdult, parseBirthDate } from './birth-date';
import { InviteScreen } from './invite-screen';
import { parseInvite, parseReset } from './parse-invite';
import { ResetConfirmScreen, ResetRequestScreen } from './reset-screens';

const API = 'http://api.test';
const CODE = `00000000-0000-7000-8000-000000000100.${'aB3-_'.repeat(8)}xyz`;
const PASSWORD = 'senha-de-teste-10';
const INSPECT = `${API}/v1/auth/invites/inspect`;
const REQUEST = `${API}/v1/auth/password-reset/request`;
const CONFIRM = `${API}/v1/auth/password-reset/confirm`;

type Invite = components['schemas']['InviteInspectResponse'];
const invite = (change: Partial<Invite> = {}): Invite => ({
  teamName: 'Equipe Exemplo',
  roles: { admin: false, coach: false, athlete: true },
  emailMasked: 'a***@exemplo.test',
  documents: [{ docKind: 'terms', version: 1, bodyPt: 'Texto dos termos.' }, { docKind: 'privacy', version: 2, bodyPt: 'Texto do aviso.' }],
  ...change,
});
const refused = (status: number, code: string, retryAfterSec: number | null = null) =>
  HttpResponse.json({ error: { code, message: 'm', details: [], requestId: 'r', retryAfterSec } }, { status });

let client: ApiClient;
const accept = vi.fn<(answer: InviteAnswer) => Promise<AcceptResult>>();
const onLogin = vi.fn();
const onHaveCode = vi.fn();
const onAskAgain = vi.fn();
const logs = () => (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level));

beforeEach(() => {
  vi.resetAllMocks();
  client = createApiClient({ baseUrl: API, getToken: async () => null });
  accept.mockResolvedValue({ ok: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const alerts = () => screen.queryAllByRole('alert').map((element) => element.textContent);

function expectTouchTargets() {
  const targets = [...document.querySelectorAll('[role=button], [role=checkbox], input, button')];
  expect(targets.length).toBeGreaterThan(0);
  for (const target of targets) {
    expect(Number.parseFloat(getComputedStyle(target).minHeight), target.outerHTML).toBeGreaterThanOrEqual(44);
    expect(target.getAttribute('aria-label'), target.outerHTML).toBeTruthy();
  }
}

describe('parseInvite e parseReset', () => {
  it.each([
    ['código puro', CODE],
    ['código com espaço e quebra de linha', `  ${CODE}\n`],
    ['código com o ponto final da frase', `${CODE}.`],
    ['link', `https://web.exemplo.test/invite/${CODE}`],
    ['link local com porta', `http://localhost:4311/invite/${CODE}`],
    ['link com parâmetro', `https://web.exemplo.test/invite/${CODE}?origem=email`],
    ['frase do e-mail', `Abra o link e crie a sua senha: https://web.exemplo.test/invite/${CODE}. No aplicativo, use este código: ${CODE}.`],
  ])('convite: aceita %s', (_, text) => expect(parseInvite(text)).toBe(CODE));

  it.each([
    ['vazio', ''],
    ['texto qualquer', 'meu convite'],
    ['link sem código', 'https://web.exemplo.test/invite/'],
    ['link de redefinição', `https://web.exemplo.test/reset?token=${CODE}`],
    ['código cortado', CODE.slice(0, 60)],
    ['código sem a equipe', CODE.slice(37)],
    ['código comprido demais', CODE + 'a'.repeat(30)],
    ['link com código cortado', `https://web.exemplo.test/invite/${CODE.slice(0, 60)}`],
    ['código com sinal estranho', CODE.replace('aB3', 'a/3')],
  ])('convite: recusa %s', (_, text) => expect(parseInvite(text)).toBeNull());

  it('redefinição: aceita o link e o código puro, e recusa o link do convite', () => {
    expect(parseReset(`https://web.exemplo.test/reset?token=${CODE}. Se não foi você, ignore.`)).toBe(CODE);
    expect(parseReset(CODE)).toBe(CODE);
    expect(parseReset(`https://web.exemplo.test/invite/${CODE}`)).toBeNull();
    expect(parseReset('lixo')).toBeNull();
  });
});

describe('data de nascimento', () => {
  // 02:59 UTC do dia 18 ainda é dia 17 em Brasília.
  const now = new Date('2026-12-18T02:59:00.000Z');

  it('põe as barras enquanto a pessoa digita, e apagar funciona', () => {
    expect(['2', '20', '200', '2005', '20051', '20051990', '20/05/1990', '20/05/19901', '20/', 'abc'].map(maskDate))
      .toEqual(['2', '20', '20/0', '20/05', '20/05/1', '20/05/1990', '20/05/1990', '20/05/1990', '20', '']);
  });

  it('converte DD/MM/AAAA e recusa data que não existe', () => {
    expect(parseBirthDate('20/05/1990', now)).toBe('1990-05-20');
    expect(parseBirthDate('29/02/2004', now)).toBe('2004-02-29');
    expect(parseBirthDate('17/12/2026', now)).toBe('2026-12-17');
    for (const bad of ['', '20/05', '20/05/90', '31/02/1990', '29/02/2005', '05/20/1990', '00/01/1990', '18/12/2026', '31/12/1899']) {
      expect(parseBirthDate(bad, now), bad).toBeNull();
    }
  });

  it('18 anos completos na data de Brasília', () => {
    expect(isAdult('2008-12-17', now)).toBe(true);
    expect(isAdult('2008-12-18', now)).toBe(false); // 17 anos e 364 dias
    expect(isAdult('2008-12-18', new Date('2026-12-18T03:00:00.000Z'))).toBe(true);
    expect(isAdult('2008-02-29', new Date('2026-02-28T02:59:00.000Z'))).toBe(false);
    expect(isAdult('2008-02-29', new Date('2026-02-28T12:00:00.000Z'))).toBe(true); // a mesma conta do banco da API
  });
});

describe('tela do convite', () => {
  const answer = (response: () => Response | Promise<Response>) => server.use(http.post(INSPECT, response));
  const show = () => render(createElement(InviteScreen, { client, accept, onLogin }));
  const sendCode = (text = CODE) => {
    type(messages.invite.code, text);
    press(messages.invite.submitCode);
  };
  async function openForm(data = invite()) {
    answer(() => HttpResponse.json(data));
    show();
    sendCode();
    await screen.findByLabelText(messages.invite.name);
  }
  function fill({ name = 'Aluno Exemplo', password = PASSWORD, birth = '20051990', docs = true } = {}) {
    type(messages.invite.name, name);
    type(messages.account.password, password);
    type(messages.invite.birthDate, birth);
    if (docs) for (const box of screen.getAllByRole('checkbox', { name: /^Li e aceito/ })) fireEvent.click(box);
  }

  it.each([['Halter', ['dumbbell']], [messages.equipment.none, []]] as const)('envia a escolha do aluno no convite (%s)', async (choice, codes) => {
    await openForm(invite({ equipmentOptions: [{ code: 'dumbbell', namePt: 'Halter' }] }));
    fill();
    press(messages.invite.submit);
    expect(accept).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: messages.invite.submit }).getAttribute('aria-busy')).not.toBe('true'));
    expect(alerts()).toContain(messages.equipment.required);
    fireEvent.click(screen.getByRole('checkbox', { name: choice }));
    press(messages.invite.submit);
    await waitFor(() => expect(accept).toHaveBeenCalledWith(expect.objectContaining({ equipment: codes })));
  });

  it('código que não é de convite não chama a API', () => {
    const inspect = vi.fn(() => HttpResponse.json(invite()));
    answer(inspect);
    show();
    expectTouchTargets();
    for (const text of ['', 'lixo']) {
      sendCode(text);
      expect(alerts()).toEqual([messages.invite.codeInvalid]);
    }
    expect(inspect).not.toHaveBeenCalled();
  });

  it('aceita o link inteiro, envia só o código e converte a data', async () => {
    let sent: unknown;
    server.use(http.post(INSPECT, async ({ request }) => {
      sent = await request.json();
      return HttpResponse.json(invite());
    }));
    show();
    sendCode(`https://web.exemplo.test/invite/${CODE}`);
    expect(await screen.findByText('Equipe: Equipe Exemplo')).toBeTruthy();
    expect(screen.getByText('Convite enviado para a***@exemplo.test')).toBeTruthy();
    expect(screen.getByText('Texto dos termos.')).toBeTruthy();
    expect(sent).toEqual({ token: CODE });
    expectTouchTargets();
    expect(field(messages.account.password).type).toBe('password');

    fill({ name: '  Aluno Exemplo ' });
    expect(field(messages.invite.birthDate).value).toBe('20/05/1990');
    press(messages.invite.submit);
    await waitFor(() => expect(accept).toHaveBeenCalledOnce());
    expect(accept).toHaveBeenCalledWith({
      token: CODE, name: 'Aluno Exemplo', password: PASSWORD, birthDate: '1990-05-20',
      acceptedDocs: [{ docKind: 'terms', version: 1 }, { docKind: 'privacy', version: 2 }],
    });
  });

  it('menor de 18 anos é recusado no aparelho, sem chamar a API', async () => {
    await openForm();
    vi.useFakeTimers({ now: new Date('2026-12-17T15:00:00.000Z'), toFake: ['Date'] });
    fill({ birth: '18122008' });
    press(messages.invite.submit);
    await waitFor(() => expect(alerts()).toEqual(['Esta versão atende só maiores de 18 anos.']));
    expect(accept).not.toHaveBeenCalled();
    type(messages.invite.birthDate, '17122008');
    press(messages.invite.submit);
    await waitFor(() => expect(accept).toHaveBeenCalledOnce());
  });

  it('campo vazio, senha curta, data errada e termo sem aceite aparecem juntos, sem chamar a API', async () => {
    await openForm();
    fill({ name: ' ', password: '123456789', birth: '31021990', docs: false });
    press(messages.invite.submit);
    await waitFor(() => expect(alerts()).toEqual([
      messages.invite.nameRequired, messages.account.passwordWeak, messages.invite.birthDateInvalid, messages.invite.docsRequired,
    ]));
    expect(accept).not.toHaveBeenCalled();
  });

  it.each([
    ['treinador', { admin: false, coach: true, athlete: false }],
    ['administrador', { admin: true, coach: false, athlete: false }],
  ])('convite de %s explica que a conta é da web e não é aceito', async (_, roles) => {
    answer(() => HttpResponse.json(invite({ roles })));
    show();
    sendCode();
    expect(await screen.findByText(messages.invite.webTitle)).toBeTruthy();
    expect(screen.getByText(messages.invite.webHelp)).toBeTruthy();
    expect(document.querySelector('input')).toBeNull();
    expect(screen.queryByRole('button', { name: messages.invite.submit })).toBeNull();
    expectTouchTargets();
    press(messages.account.backToLogin);
    expect(onLogin).toHaveBeenCalledOnce();
    expect(accept).not.toHaveBeenCalled();
  });

  it.each<[string, () => Response, string]>([
    ['convite vencido ou usado', () => refused(410, 'TOKEN_INVALID'), 'Este link não vale mais. Peça um novo convite ao administrador.'],
    ['muitas tentativas', () => refused(429, 'RATE_LIMITED', 61), 'Muitas tentativas. Tente de novo em 2 minutos.'],
    ['código recusado pela API', () => refused(400, 'VALIDATION_FAILED'), messages.invite.codeInvalid],
  ])('%s: volta ao campo com o motivo', async (_, response, text) => {
    answer(response);
    show();
    sendCode();
    await waitFor(() => expect(alerts()).toEqual([text]));
    expect(field(messages.invite.code).value).toBe(CODE);
  });

  const refusal = (status: number, code: string, retryAfterSec: number | null = null): AcceptResult => ({ ok: false, reason: 'refused', status, code, retryAfterSec });
  it.each<[string, AcceptResult, string]>([
    ['menor de idade pela API', refusal(422, 'AGE_UNDER_18'), messages.invite.under18],
    ['senha fraca', refusal(422, 'PASSWORD_WEAK'), messages.account.passwordWeak],
    ['e-mail em uso', refusal(409, 'EMAIL_IN_USE'), 'Não foi possível usar este e-mail.'],
    ['convite usado no meio do caminho', refusal(410, 'TOKEN_INVALID'), messages.invite.expiredOnSubmit],
    ['outra conta conectada', { ok: false, reason: 'otherAccount' }, messages.invite.otherAccount],
    ['muitas tentativas', refusal(429, 'RATE_LIMITED', 60), 'Muitas tentativas. Tente de novo em 1 minuto.'],
    ['dados inválidos', refusal(400, 'VALIDATION_FAILED'), messages.account.checkFields],
    ['mesmos documentos', refusal(422, 'VALIDATION_FAILED'), messages.account.checkFields],
    ['sem acesso', refusal(403, 'FORBIDDEN'), `${messages.state.forbidden} ${messages.state.forbiddenHelp}`],
    ['autorização recusada', refusal(403, 'CONSENT_REQUIRED'), messages.state.consentNeeded(messages.consentTerms.missing)],
    ['sem internet', { ok: false, reason: 'offline' }, `${messages.state.offline} ${messages.invite.offline}`],
    ['erro do servidor', { ok: false, reason: 'failed' }, messages.state.error],
  ])('recusa no envio (%s) mantém o que a pessoa digitou', async (_, result, text) => {
    accept.mockResolvedValue(result);
    await openForm();
    fill();
    press(messages.invite.submit);
    await waitFor(() => expect(alerts()).toEqual([text]));
    expect(field(messages.invite.name).value).toBe('Aluno Exemplo');
    expect(screen.getAllByRole('checkbox').every((box) => box.getAttribute('aria-checked') === 'true')).toBe(true);
  });

  it('documento trocado no meio do caminho: mostra o texto novo e exige outro aceite', async () => {
    await openForm();
    fill();
    accept.mockResolvedValue(refusal(422, 'VALIDATION_FAILED'));
    answer(() => HttpResponse.json(invite({ documents: [{ docKind: 'terms', version: 3, bodyPt: 'Texto novo.' }] })));
    press(messages.invite.submit);
    expect(await screen.findByText('Texto novo.')).toBeTruthy();
    expect(alerts()).toEqual([messages.terms.outdated]);
    expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('false');
    expect(field(messages.invite.name).value).toBe('Aluno Exemplo');
  });

  it('conta criada sem entrada: leva ao login em vez de pedir outro convite', async () => {
    accept.mockResolvedValue({ ok: false, reason: 'created' });
    await openForm();
    fill();
    press(messages.invite.submit);
    expect(await screen.findByText(messages.invite.createdTitle)).toBeTruthy();
    press(messages.account.goToLogin);
    expect(onLogin).toHaveBeenCalledOnce();
  });

  it('dois toques enviam uma vez só', async () => {
    accept.mockReturnValue(new Promise(() => undefined));
    await openForm();
    fill();
    press(messages.invite.submit);
    press(messages.invite.submit);
    await waitFor(() => expect(screen.getByRole('button', { name: messages.invite.submit }).getAttribute('aria-busy')).toBe('true'));
    expect(accept).toHaveBeenCalledOnce();
  });

  it('o código sai do campo depois de lido e não vai para o log', async () => {
    const spies = logs();
    await openForm();
    fill();
    press(messages.invite.submit);
    await waitFor(() => expect(accept).toHaveBeenCalledOnce());
    expect(document.documentElement.outerHTML).not.toContain(CODE);
    expect([...document.querySelectorAll('input')].map(({ value }) => value)).not.toContain(CODE);
    expect(JSON.stringify(spies.map((spy) => spy.mock.calls))).not.toContain(CODE);
  });

  describe('os seis estados', () => {
    const retry = async () => {
      answer(() => HttpResponse.json(invite()));
      press(messages.state.retry);
      expect(await screen.findByLabelText(messages.invite.name)).toBeTruthy();
    };

    it('vazio: convite sem documentos para aceitar', async () => {
      answer(() => HttpResponse.json(invite({ documents: [] })));
      show();
      sendCode();
      expect(await screen.findByText(messages.invite.noDocuments)).toBeTruthy();
      expectTouchTargets();
      await retry();
    });

    it('carregando, e depois de 10 segundos oferece nova tentativa', async () => {
      vi.useFakeTimers();
      answer(() => new Promise<never>(() => undefined));
      show();
      sendCode();
      expect(screen.getByText(messages.state.loading)).toBeTruthy();
      await act(() => vi.advanceTimersByTimeAsync(SLOW_AFTER_MS));
      expect(screen.getByText(messages.state.loadingSlow)).toBeTruthy();
      vi.useRealTimers();
      await retry();
    });

    it.each<[string, () => Response]>([
      ['erro do servidor', () => refused(500, 'INTERNAL')],
      ['página da rede no lugar da API', () => new HttpResponse('<html></html>', { status: 200 })],
      ['JSON de outra origem', () => HttpResponse.json({ ok: true })],
    ])('erro: %s', async (_, response) => {
      answer(response);
      show();
      sendCode();
      expect((await screen.findByRole('alert')).textContent).toContain(messages.state.error);
      expectTouchTargets();
      await retry();
    });

    it('sem internet', async () => {
      answer(() => HttpResponse.error());
      show();
      sendCode();
      expect(await screen.findByText(messages.state.offline)).toBeTruthy();
      expect(screen.getByText(messages.invite.offline)).toBeTruthy();
      expectTouchTargets();
      await retry();
    });

    it('sem acesso, e autorização recusada ou revogada', async () => {
      answer(() => refused(403, 'FORBIDDEN'));
      const { unmount } = show();
      sendCode();
      expect((await screen.findByRole('alert')).textContent).toContain(messages.state.forbidden);
      expectTouchTargets();
      unmount();
      answer(() => refused(403, 'CONSENT_REQUIRED'));
      show();
      sendCode();
      expect((await screen.findByRole('alert')).textContent).toContain(messages.state.consentNeeded(messages.consentTerms.missing));
      expectTouchTargets();
    });
  });
});

describe.each<[string, string, number, string, () => void]>([
  ['pedido', REQUEST, 202, messages.reset.submit, () => {
    render(createElement(ResetRequestScreen, { client, onHaveCode, onLogin }));
    type(messages.login.email, 'aluno@exemplo.test');
  }],
  ['confirmação', CONFIRM, 204, messages.reset.confirmSubmit, () => {
    render(createElement(ResetConfirmScreen, { client, onAskAgain, onLogin }));
    type(messages.reset.code, CODE);
    type(messages.account.newPassword, PASSWORD);
  }],
])('redefinição de senha, %s: estados da tela', (_, path, success, submit, open) => {
  it.each<[string, () => Response, string]>([
    ['erro', () => refused(500, 'INTERNAL'), messages.state.error],
    ['página da rede no lugar da API', () => new HttpResponse('<html></html>', { status: 200 }), messages.state.error],
    ['resposta vazia de outra origem', () => new HttpResponse(null, { status: 200 }), messages.state.error],
    ['sem internet', () => HttpResponse.error(), `${messages.state.offline} ${messages.reset.offline}`],
    ['sem acesso', () => refused(403, 'FORBIDDEN'), `${messages.state.forbidden} ${messages.state.forbiddenHelp}`],
    ['autorização recusada', () => refused(403, 'CONSENT_REQUIRED'), messages.state.consentNeeded(messages.consentTerms.missing)],
    ['muitas tentativas', () => refused(429, 'RATE_LIMITED', 120), 'Muitas tentativas. Tente de novo em 2 minutos.'],
    ['dados inválidos', () => refused(400, 'VALIDATION_FAILED'), messages.account.checkFields],
  ])('%s: mostra o motivo, mantém os campos e deixa tentar de novo', async (_name, response, text) => {
    server.use(http.post(path, response));
    open();
    expectTouchTargets();
    const typed = [...document.querySelectorAll('input')].map(({ value }) => value);
    press(submit);
    await waitFor(() => expect(alerts()).toEqual([text]));
    expect([...document.querySelectorAll('input')].map(({ value }) => value)).toEqual(typed);
    server.use(http.post(path, () => new HttpResponse(null, { status: success })));
    await waitFor(() => expect(screen.getByRole('button', { name: submit }).getAttribute('aria-busy')).not.toBe('true'));
    press(submit);
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(alerts()).toEqual([]);
  });

  it('enviando, e depois de 10 segundos avisa que está demorando', async () => {
    vi.useFakeTimers();
    server.use(http.post(path, () => new Promise<never>(() => undefined)));
    open();
    press(submit);
    expect(screen.getByRole('button', { name: submit }).getAttribute('aria-busy')).toBe('true');
    await act(() => vi.advanceTimersByTimeAsync(SLOW_AFTER_MS));
    expect(screen.getByText(messages.account.slow)).toBeTruthy();
  });
});

describe('pedido de redefinição de senha', () => {
  it('a mensagem é a mesma para e-mail cadastrado e para e-mail inexistente', async () => {
    const known = ['aluno@exemplo.test'];
    const mailed: string[] = [];
    server.use(http.post(REQUEST, async ({ request }) => {
      const { email } = (await request.json()) as { email: string };
      if (known.includes(email)) mailed.push(email);
      return new HttpResponse(null, { status: 202 });
    }));
    const pages: string[] = [];
    for (const email of ['aluno@exemplo.test', 'ninguem@exemplo.test']) {
      const { container, unmount } = render(createElement(ResetRequestScreen, { client, onHaveCode, onLogin }));
      type(messages.login.email, email);
      press(messages.reset.submit);
      expect((await screen.findByRole('status')).textContent).toContain('Se o e-mail estiver cadastrado, enviamos um link.');
      await waitFor(() => expect(screen.getByRole('button', { name: messages.reset.submit }).getAttribute('aria-busy')).not.toBe('true'));
      pages.push(container.innerHTML.replaceAll(email, ''));
      unmount();
    }
    expect(mailed).toEqual(known);
    expect(pages[0]).toBe(pages[1]);
  });

  it('campo vazio pede o e-mail sem chamar a API, e as saídas funcionam', async () => {
    render(createElement(ResetRequestScreen, { client, onHaveCode, onLogin }));
    press(messages.reset.submit);
    await waitFor(() => expect(alerts()).toEqual([messages.reset.emailRequired]));
    press(messages.reset.haveCode);
    press(messages.account.backToLogin);
    expect([onHaveCode.mock.calls.length, onLogin.mock.calls.length]).toEqual([1, 1]);
  });
});

describe('confirmação da nova senha', () => {
  const open = () => render(createElement(ResetConfirmScreen, { client, onAskAgain, onLogin }));

  it('envia só o código e a senha nova, e depois não mostra nem registra nenhum dos dois', async () => {
    const spies = logs();
    let sent: unknown;
    server.use(http.post(CONFIRM, async ({ request }) => {
      sent = await request.json();
      return new HttpResponse(null, { status: 204 });
    }));
    open();
    expect(field(messages.account.newPassword).type).toBe('password');
    type(messages.reset.code, `https://web.exemplo.test/reset?token=${CODE}`);
    type(messages.account.newPassword, PASSWORD);
    press(messages.reset.confirmSubmit);
    expect(await screen.findByText(messages.reset.doneTitle)).toBeTruthy();
    expect(sent).toEqual({ token: CODE, newPassword: PASSWORD });
    expect(document.documentElement.outerHTML).not.toContain(CODE);
    expect(JSON.stringify(spies.map((spy) => spy.mock.calls))).not.toContain(CODE);
    press(messages.account.goToLogin);
    expect(onLogin).toHaveBeenCalledOnce();
  });

  it('código errado e senha curta não chamam a API', async () => {
    open();
    type(messages.reset.code, 'lixo');
    type(messages.account.newPassword, 'curta');
    press(messages.reset.confirmSubmit);
    await waitFor(() => expect(alerts()).toEqual([messages.reset.codeInvalid, messages.account.passwordWeak]));
  });

  it.each([
    [410, 'TOKEN_INVALID', messages.reset.expired],
    [422, 'PASSWORD_WEAK', messages.account.passwordWeak],
  ])('%s %s aparece ao lado do campo', async (status, code, text) => {
    server.use(http.post(CONFIRM, () => refused(status, code)));
    open();
    type(messages.reset.code, CODE);
    type(messages.account.newPassword, PASSWORD);
    press(messages.reset.confirmSubmit);
    await waitFor(() => expect(alerts()).toEqual([text]));
    press(messages.reset.askAgain);
    await waitFor(() => expect(onAskAgain).toHaveBeenCalledOnce());
  });
});

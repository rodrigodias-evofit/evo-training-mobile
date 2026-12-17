import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { SLOW_AFTER_MS } from '@/components/request';
import { messages } from '@/core/i18n/messages.pt-BR';
import { server } from '@/test/setup';
import { DevicesScreen } from './devices-screen';
import { ProfileScreen } from './profile-screen';
import { TermsScreen } from './terms-screen';

const API = 'http://api.test';
let client: ApiClient; // nasce no `beforeEach`: o cliente guarda o `fetch` que existe quando ele é criado
const refused = (status: number, code: string) =>
  HttpResponse.json({ error: { code, message: 'm', details: [], requestId: 'r', retryAfterSec: null } }, { status });
const noContent = () => new HttpResponse(null, { status: 204 });
const button = (name: string) => screen.getByRole('button', { name });
const isOff = (element: Element) => element.getAttribute('aria-disabled') === 'true';

type Device = components['schemas']['SessionItem'];
const device = (n: number, change: Partial<Device>): Device => ({
  id: `00000000-0000-7000-8000-00000000000${n}`, client: 'mobile', deviceLabel: null, lastUsedAt: '2026-12-17T17:32:00.000Z', current: false, ...change,
});
const DEVICES = [
  device(1, { deviceLabel: 'Aparelho Um', current: true }),
  device(2, { deviceLabel: 'Aparelho Dois' }),
  device(3, { client: 'web', lastUsedAt: '2026-12-18T02:59:00.000Z' }),
];

type Doc = components['schemas']['TermsDocument'];
const doc = (docKind: Doc['docKind'], change: Partial<Doc> = {}): Doc => ({
  docKind, version: 1, bodyPt: `Texto de ${docKind}.`, publishedAt: '2026-12-17T12:00:00.000Z', accepted: false, acceptedAt: null, ...change,
});

const onEndCurrent = vi.fn<() => Promise<void>>();
const onConsent = vi.fn();
const onAccepted = vi.fn<() => Promise<boolean>>();
const onLeave = vi.fn<() => Promise<void>>();
const devicesScreen = () => createElement(DevicesScreen, { client, onEndCurrent, onConsent });
const termsScreen = () => createElement(TermsScreen, { client, onAccepted, onLeave });

beforeEach(() => {
  vi.resetAllMocks();
  client = createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' });
  onEndCurrent.mockResolvedValue();
  onAccepted.mockResolvedValue(true);
  onLeave.mockResolvedValue();
});
afterEach(() => vi.useRealTimers());

function expectTouchTargets() {
  const targets = [...document.querySelectorAll('[role=button], [role=checkbox], [role=link], button')];
  expect(targets.length).toBeGreaterThan(0);
  for (const target of targets) {
    expect(Number.parseFloat(getComputedStyle(target).minHeight), target.outerHTML).toBeGreaterThanOrEqual(44);
    expect(target.getAttribute('aria-label')).toBeTruthy();
  }
}

describe.each<[string, string, () => ReactElement, unknown, string, string, string]>([
  ['aparelhos', '/v1/me/sessions', devicesScreen, DEVICES.slice(0, 1), messages.devices.empty, messages.devices.offline, 'Aparelho Um'],
  ['termos', '/v1/me/terms', termsScreen, { documents: [doc('terms', { accepted: true })] }, messages.terms.empty, messages.terms.offline, messages.terms.empty],
])('os seis estados da tela de %s', (_, path, makeScreen, emptyData, emptyText, offlineHelp, loadedText) => {
  const answer = (response: () => Response) => server.use(http.get(API + path, response));

  it('vazio', async () => {
    answer(() => HttpResponse.json(emptyData as object));
    render(makeScreen());
    expect(await screen.findByText(emptyText)).toBeTruthy();
    expectTouchTargets();
  });

  it('carregando, e depois de 10 segundos oferece nova tentativa', async () => {
    vi.useFakeTimers();
    server.use(http.get(API + path, () => new Promise<never>(() => undefined)));
    render(makeScreen());
    expect(screen.getByText(messages.state.loading)).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(SLOW_AFTER_MS));
    expect(screen.getByText(messages.state.loadingSlow)).toBeTruthy();
    vi.useRealTimers();
    answer(() => HttpResponse.json(emptyData as object));
    fireEvent.click(button(messages.state.retry));
    expect(await screen.findByText(loadedText)).toBeTruthy();
  });

  it('erro, com nova tentativa', async () => {
    answer(() => refused(500, 'INTERNAL'));
    render(makeScreen());
    expect((await screen.findByRole('alert')).textContent).toContain(messages.state.error);
    expectTouchTargets();
    answer(() => HttpResponse.json(emptyData as object));
    fireEvent.click(button(messages.state.retry));
    expect(await screen.findByText(loadedText)).toBeTruthy();
  });

  it('resposta que não é da API é erro, e não falta de internet', async () => {
    answer(() => new HttpResponse('<html></html>', { status: 200 }));
    render(makeScreen());
    expect((await screen.findByRole('alert')).textContent).toContain(messages.state.error);
  });

  it('sem internet, com nova tentativa', async () => {
    answer(() => HttpResponse.error());
    render(makeScreen());
    expect(await screen.findByText(messages.state.offline)).toBeTruthy();
    expect(screen.getByText(offlineHelp)).toBeTruthy();
    expectTouchTargets();
    answer(() => HttpResponse.json(emptyData as object));
    fireEvent.click(button(messages.state.retry));
    expect(await screen.findByText(loadedText)).toBeTruthy();
  });

  it('sem acesso', async () => {
    answer(() => refused(403, 'FORBIDDEN'));
    render(makeScreen());
    expect((await screen.findByRole('alert')).textContent).toContain(messages.state.forbidden);
  });

  it('autorização recusada ou revogada', async () => {
    answer(() => refused(403, 'CONSENT_REQUIRED'));
    render(makeScreen());
    expect((await screen.findByRole('alert')).textContent).toContain(messages.state.consentNeeded(messages.consentTerms.missing));
    expectTouchTargets();
    expect(button(messages.state.consentGo)).toBeTruthy();
  });
});

describe('tela de aparelhos', () => {
  const open = async () => {
    server.use(http.get(`${API}/v1/me/sessions`, () => HttpResponse.json(DEVICES)));
    render(devicesScreen());
    await screen.findByText('Aparelho Dois');
  };

  it('mostra nome, tipo, último uso no fuso de Brasília e o selo deste aparelho', async () => {
    await open();
    const [first, second, third] = screen.getAllByRole('listitem');
    expect(within(first!).getByText('Este aparelho')).toBeTruthy();
    expect(within(first!).getByText('Último uso em 17/12/2026 às 14:32')).toBeTruthy();
    expect(within(second!).queryByText('Este aparelho')).toBeNull();
    expect(within(third!).getByText('Último uso em 17/12/2026 às 23:59')).toBeTruthy();
    expect(within(second!).getByText('Aplicativo')).toBeTruthy();
    expect(within(third!).getAllByText('Navegador')).toHaveLength(1); // sem nome, o tipo é o nome
    expect(screen.queryByText(messages.devices.empty)).toBeNull();
    expectTouchTargets();
  });

  it('encerra uma sessão na API e só então a tira da lista', async () => {
    const ended: string[] = [];
    server.use(http.delete(`${API}/v1/me/sessions/:id`, ({ params }) => {
      ended.push(String(params.id));
      return noContent();
    }));
    await open();
    fireEvent.click(button('Encerrar Aparelho Dois'));
    expect(screen.getByText('Aparelho Dois')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Aparelho Dois')).toBeNull());
    expect(ended).toEqual([DEVICES[1]!.id]);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(onEndCurrent).not.toHaveBeenCalled();
  });

  it('falha ao encerrar mantém o aparelho na lista; 404 quer dizer que a sessão já acabou', async () => {
    await open();
    for (const [response, text] of [[() => refused(500, 'INTERNAL'), messages.state.error], [() => HttpResponse.error(), messages.state.offline]] as const) {
      server.use(http.delete(`${API}/v1/me/sessions/:id`, response));
      fireEvent.click(button('Encerrar Aparelho Dois'));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(text));
      await waitFor(() => expect(isOff(button('Encerrar Aparelho Dois'))).toBe(false));
      expect(screen.getByText('Aparelho Dois')).toBeTruthy();
    }
    server.use(http.delete(`${API}/v1/me/sessions/:id`, () => refused(404, 'NOT_FOUND')));
    fireEvent.click(button('Encerrar Aparelho Dois'));
    await waitFor(() => expect(screen.queryByText('Aparelho Dois')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('encerra todas as outras e mostra o vazio', async () => {
    const all = vi.fn(noContent);
    server.use(http.delete(`${API}/v1/me/sessions`, all));
    await open();
    fireEvent.click(button(messages.devices.endOthers));
    expect(await screen.findByText(messages.devices.empty)).toBeTruthy();
    expect(all).toHaveBeenCalledOnce();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: messages.devices.endOthers })).toBeNull();
  });

  it('encerrar este aparelho é sair da conta', async () => {
    await open();
    fireEvent.click(button('Encerrar este aparelho'));
    await waitFor(() => expect(onEndCurrent).toHaveBeenCalledOnce());
  });
});

describe('tela de termos', () => {
  const box = (title: string) => screen.getByRole('checkbox', { name: `Li e aceito: ${title}` });
  const open = async (documents = [doc('terms'), doc('privacy', { version: 2 })]) => {
    server.use(http.get(`${API}/v1/me/terms`, () => HttpResponse.json({ documents })));
    render(termsScreen());
    await screen.findByText(messages.terms.intro);
  };

  it('só continua com todas as caixas marcadas, e envia a versão que a pessoa leu', async () => {
    const sent: unknown[] = [];
    server.use(http.post(`${API}/v1/me/terms-acceptances`, async ({ request }) => {
      sent.push(await request.json());
      return noContent();
    }));
    await open();
    expect(screen.getByText('Texto de terms.')).toBeTruthy();
    expect(screen.getByText('Texto de privacy.')).toBeTruthy();
    expectTouchTargets();
    expect(isOff(button('Continuar'))).toBe(true);
    fireEvent.click(box('Termos de uso'));
    expect(box('Termos de uso').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(button('Continuar'));
    expect(sent).toEqual([]);
    fireEvent.click(box('Aviso de privacidade'));
    fireEvent.click(button('Continuar'));
    await waitFor(() => expect(onAccepted).toHaveBeenCalledOnce());
    expect(sent).toEqual([{ docKind: 'terms', version: 1 }, { docKind: 'privacy', version: 2 }]);
  });

  it('mostra só o documento pendente', async () => {
    await open([doc('terms', { accepted: true, acceptedAt: '2026-12-17T12:00:00.000Z' }), doc('privacy')]);
    expect(screen.queryByText('Texto de terms.')).toBeNull();
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  });

  it('versão trocada no meio do caminho: mostra o texto novo e exige outro aceite', async () => {
    await open([doc('terms')]);
    server.use(
      http.post(`${API}/v1/me/terms-acceptances`, () => refused(422, 'VALIDATION_FAILED')),
      http.get(`${API}/v1/me/terms`, () => HttpResponse.json({ documents: [doc('terms', { version: 2, bodyPt: 'Texto novo.' })] })),
    );
    fireEvent.click(box('Termos de uso'));
    fireEvent.click(button('Continuar'));
    expect(await screen.findByText('Texto novo.')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(messages.terms.outdated);
    expect(box('Termos de uso').getAttribute('aria-checked')).toBe('false');
    expect(onAccepted).not.toHaveBeenCalled();
  });

  it('falha ao enviar mantém as marcas e não avança', async () => {
    await open([doc('terms')]);
    fireEvent.click(box('Termos de uso'));
    for (const [response, text] of [[() => refused(500, 'INTERNAL'), messages.state.error], [() => HttpResponse.error(), messages.state.offline]] as const) {
      server.use(http.post(`${API}/v1/me/terms-acceptances`, response));
      fireEvent.click(button('Continuar'));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(text));
      await waitFor(() => expect(isOff(button('Continuar'))).toBe(false));
    }
    expect(box('Termos de uso').getAttribute('aria-checked')).toBe('true');
    expect(onAccepted).not.toHaveBeenCalled();
  });

  it('quem não aceita pode sair da conta', async () => {
    await open();
    fireEvent.click(button(messages.terms.leave));
    await waitFor(() => expect(onLeave).toHaveBeenCalledOnce());
    expect(onAccepted).not.toHaveBeenCalled();
  });
});

it('o perfil lista o menu e abre o item tocado', () => {
  const onOpen = vi.fn();
  render(createElement(ProfileScreen, { onOpen }));
  expectTouchTargets();
  fireEvent.click(screen.getByRole('link', { name: 'Aparelhos' }));
  expect(onOpen).toHaveBeenCalledWith('/perfil/aparelhos');
});

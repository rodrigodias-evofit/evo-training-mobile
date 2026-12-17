import { act, fireEvent, render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { SLOW_AFTER_MS } from '@/components/request';
import { messages } from '@/core/i18n/messages.pt-BR';
import { server } from './setup';

export const API = 'http://api.test';

export const refused = (status: number, code: string, details: object[] = []) =>
  HttpResponse.json({ error: { code, message: 'm', details, requestId: 'r', retryAfterSec: null } }, { status });
export const noContent = () => new HttpResponse(null, { status: 204 });

export const button = (name: string) => screen.getByRole('button', { name });
export const radio = (name: string) => screen.getByRole('radio', { name });
export const press = (element: Element) => void fireEvent.click(element);
export const type = (label: string, value: string) => void fireEvent.change(screen.getByLabelText(label), { target: { value } });
export const isOff = (element: Element) => element.getAttribute('aria-disabled') === 'true';
export const isChecked = (element: Element) => element.getAttribute('aria-checked') === 'true';
export const alerts = () => screen.queryAllByRole('alert').map((element) => element.textContent);

export function expectTouchTargets() {
  const targets = [...document.querySelectorAll('[role=button], [role=checkbox], [role=radio], [role=switch], [role=link], button, input, textarea')];
  expect(targets.length).toBeGreaterThan(0);
  for (const target of targets) {
    expect(Number.parseFloat(getComputedStyle(target).minHeight), target.outerHTML).toBeGreaterThanOrEqual(44);
    expect(target.getAttribute('aria-label'), target.outerHTML).toBeTruthy();
  }
}

interface ScreenStates {
  path: string;
  makeScreen: () => ReactElement;
  empty: { body: object; text: string };
  full: { body: object; text: string };
  offlineHelp: string;
  /** Autorização que a tela pede. */
  consent?: string;
  onConsent: () => void;
}

/** Os seis estados: vazio, carregando, erro, sem internet, sem acesso e autorização recusada ou revogada. */
export function itHasTheSixStates({ path, makeScreen, empty, full, offlineHelp, consent = messages.consentTerms.missing, onConsent }: ScreenStates) {
  const answer = (response: () => Response) => server.use(http.get(API + path, response));
  const retryLoads = async () => {
    answer(() => HttpResponse.json(full.body));
    press(button(messages.state.retry));
    expect(await screen.findByText(full.text)).toBeTruthy();
  };
  afterEach(() => void vi.useRealTimers());

  it('vazio', async () => {
    answer(() => HttpResponse.json(empty.body));
    render(makeScreen());
    expect(await screen.findByText(empty.text)).toBeTruthy();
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
    await retryLoads();
  });

  it('erro, com nova tentativa', async () => {
    answer(() => refused(500, 'INTERNAL'));
    render(makeScreen());
    expect((await screen.findByRole('alert')).textContent).toContain(messages.state.error);
    expectTouchTargets();
    await retryLoads();
  });

  it('sem internet, com nova tentativa', async () => {
    answer(() => HttpResponse.error());
    render(makeScreen());
    expect(await screen.findByText(messages.state.offline)).toBeTruthy();
    expect(screen.getByText(offlineHelp)).toBeTruthy();
    expectTouchTargets();
    await retryLoads();
  });

  it('sem acesso', async () => {
    answer(() => refused(403, 'FORBIDDEN'));
    render(makeScreen());
    expect((await screen.findByRole('alert')).textContent).toContain(messages.state.forbidden);
  });

  it('autorização recusada ou revogada', async () => {
    answer(() => refused(403, 'CONSENT_REQUIRED', [{ kinds: ['health'] }]));
    render(makeScreen());
    expect((await screen.findByRole('alert')).textContent).toContain(messages.state.consentNeeded(consent));
    press(button(messages.state.consentGo));
    expect(onConsent).toHaveBeenCalledOnce();
  });
}

import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '@/api/client';
import { messages } from '@/core/i18n/messages.pt-BR';
import { ProfileScreen } from '@/features/settings';
import { alerts, API, button, expectTouchTargets, isChecked, isOff, itHasTheSixStates, press, radio, refused } from '@/test/screen';
import { server } from '@/test/setup';
import { ConsentScreen } from './consent-screen';
import { ConsentsScreen } from './consents-screen';
import { CONSENT_KINDS, isConsentKind, requiredConsents, type ConsentKind, type ConsentStatus } from './required';

// O menu do Perfil vem de `features/settings`, que também exporta o guarda de rota. O guarda depende de módulos do aparelho.
vi.mock('expo-router', () => ({ Redirect: () => null }));
vi.mock('@/core/auth', () => ({}));

const CONSENTS = '/v1/athletes/me/consents';
const TEXTS = '/v1/consents/texts';
const t = messages.consents;
const DECIDED = '2026-12-17T17:32:00.000Z';

const status = (kind: ConsentKind, state: ConsentStatus['state'] = 'never', change: Partial<ConsentStatus> = {}): ConsentStatus => ({
  kind, state, decidedAt: state === 'never' ? null : DECIDED, textVersion: state === 'never' ? null : 1, currentTextVersion: 1, stale: false, ...change,
});
const all = (...changes: ConsentStatus[]) => ({ consents: CONSENT_KINDS.map((kind) => changes.find((change) => change.kind === kind) ?? status(kind)) });
const texts = (version = 1) => ({
  texts: CONSENT_KINDS.map((kind) => ({ kind, version, bodyPt: `Texto de ${kind}, versão ${version}.`, publishedAt: '2026-12-17T12:00:00.000Z' })),
});

let client: ApiClient;
let sent: unknown[];
const onOpen = vi.fn<(kind: ConsentKind) => void>();
const onConsent = vi.fn();
const listScreen = () => createElement(ConsentsScreen, { client, onOpen, onConsent });
const oneScreen = (kind: ConsentKind) => createElement(ConsentScreen, { client, kind, onConsent });

/** A API de mentira deste arquivo: guarda a decisão e responde com ela. */
function api(current: ConsentStatus, version = 1) {
  server.use(
    http.get(API + TEXTS, () => HttpResponse.json(texts(version))),
    http.get(API + CONSENTS, () => HttpResponse.json(all(current))),
    http.post(API + CONSENTS, async ({ request }) => {
      const body = (await request.json()) as { kind: ConsentKind; decision: 'granted' | 'declined' | 'revoked'; textVersion: number };
      sent.push(body);
      return HttpResponse.json(status(body.kind, body.decision, { textVersion: body.textVersion, currentTextVersion: version }));
    }),
  );
}
async function open(current: ConsentStatus, version = 1) {
  api(current, version);
  render(oneScreen(current.kind));
  await screen.findByText(`Texto de ${current.kind}, versão ${version}.`);
}
const stateNow = (state: keyof typeof t.state) => screen.findByText(t.stateNow(t.state[state]));

beforeEach(() => {
  vi.resetAllMocks();
  client = createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' });
  sent = [];
});

describe('os seis estados da lista de autorizações', () => itHasTheSixStates({
  path: CONSENTS, makeScreen: listScreen, offlineHelp: t.offline, onConsent,
  empty: { body: { consents: [] }, text: t.empty }, full: { body: all(), text: t.intro },
}));

describe('os seis estados da tela de uma autorização', () => {
  beforeEach(() => server.use(http.get(API + TEXTS, () => HttpResponse.json(texts()))));
  itHasTheSixStates({
    path: CONSENTS, makeScreen: () => oneScreen('health'), offlineHelp: t.offline, onConsent,
    empty: { body: { consents: [] }, text: t.empty }, full: { body: all(), text: 'Texto de health, versão 1.' },
  });
});

it('treino, WOD e PDF não dependem de nenhuma autorização', () => {
  expect(requiredConsents('workout')).toEqual([]);
  expect(requiredConsents('wod')).toEqual([]);
  expect(requiredConsents('pdf')).toEqual([]);
  expect(requiredConsents('injury')).toEqual(['health']);
  expect(requiredConsents('meal_ai')).toEqual(['health_diary', 'meal_ai']);
});

it('só os seis tipos abrem a tela de uma autorização', () => {
  expect(CONSENT_KINDS.every(isConsentKind)).toBe(true);
  expect(['terms', '', undefined, 'toString'].some(isConsentKind)).toBe(false);
});

describe('lista', () => {
  it('mostra as seis na ordem fixa, com a etiqueta do estado, e abre a tocada', async () => {
    const body = all(status('health', 'granted'), status('health_diary', 'declined'), status('meal_ai', 'revoked'), status('album', 'granted', { stale: true }));
    server.use(http.get(API + CONSENTS, () => HttpResponse.json({ consents: body.consents.toReversed() })));
    render(listScreen());
    await screen.findByText(t.intro);
    const labels = [t.state.granted, t.state.declined, t.state.revoked, t.state.stale, t.state.never, t.state.never];
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(6);
    CONSENT_KINDS.forEach((kind, i) => {
      expect(within(items[i]!).getByText(t.kind[kind].name)).toBeTruthy();
      expect(within(items[i]!).getByText(labels[i]!)).toBeTruthy();
      expect(within(items[i]!).getByText(t.kind[kind].allows)).toBeTruthy();
    });
    expectTouchTargets();
    press(screen.getByRole('link', { name: /^Álbum de evolução\. Texto desatualizado\./ }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('album');
  });
});

describe('uma autorização', () => {
  it('revogar leva 3 toques a partir do Perfil, com "manter" já marcado e o efeito na tela', async () => {
    let taps = 0;
    const tap = (element: Element) => {
      taps += 1;
      press(element);
    };
    const onMenu = vi.fn();
    api(status('health', 'granted'));

    render(createElement(ProfileScreen, { onOpen: onMenu }));
    tap(screen.getByRole('link', { name: 'Autorizações' }));
    expect(onMenu).toHaveBeenCalledWith('/perfil/autorizacoes');
    cleanup();

    render(listScreen());
    tap(await screen.findByRole('link', { name: /^Dados de saúde\./ }));
    expect(onOpen).toHaveBeenCalledWith('health');
    cleanup();

    render(oneScreen('health'));
    await screen.findByText(t.kind.health.revoking);
    expect(isChecked(radio(t.keep))).toBe(true);
    expect(isChecked(radio(t.erase))).toBe(false);
    expectTouchTargets();
    tap(button(t.revoke));
    expect(await stateNow('revoked')).toBeTruthy();
    expect(taps).toBeLessThanOrEqual(3);
    expect(sent).toEqual([{ kind: 'health', textVersion: 1, decision: 'revoked', eraseData: false }]);
  });

  it.each(['health', 'health_diary', 'album'] as const)('%s: "Apagar agora" envia eraseData', async (kind) => {
    await open(status(kind, 'granted'));
    expect(screen.queryByText(t.eraseHelp)).toBeNull();
    press(radio(t.erase));
    expect(screen.getByText(t.eraseHelp)).toBeTruthy();
    press(button(t.revoke));
    await stateNow('revoked');
    expect(sent).toEqual([{ kind, textVersion: 1, decision: 'revoked', eraseData: true }]);
  });

  it.each(['meal_ai', 'album_coach', 'bodyfat'] as const)('%s: não há dado para apagar, e eraseData não vai', async (kind) => {
    await open(status(kind, 'granted'));
    expect(screen.getByText(t.kind[kind].revoking)).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    press(button(t.revoke));
    await stateNow('revoked');
    expect(sent).toEqual([{ kind, textVersion: 1, decision: 'revoked' }]);
  });

  it.each([
    ['never', [t.grant, t.decline]], ['declined', [t.grant, t.decline]], ['revoked', [t.grant]], ['granted', [t.revoke]],
  ] as const)('no estado %s só aparecem as decisões possíveis', async (state, expected) => {
    await open(status('health', state));
    expect(screen.getAllByRole('button').map((element) => element.getAttribute('aria-label'))).toEqual(expected);
  });

  it('texto desatualizado: o aluno ativa a versão nova ou revoga', async () => {
    await open(status('health', 'granted', { stale: true, currentTextVersion: 2 }), 2);
    expect(await stateNow('stale')).toBeTruthy();
    expect(screen.getByText(t.staleHelp)).toBeTruthy();
    expect(button(t.revoke)).toBeTruthy();
    press(button(t.grant));
    await stateNow('granted');
    expect(sent).toEqual([{ kind: 'health', textVersion: 2, decision: 'granted' }]);
  });

  it('recusar todas as seis grava seis recusas', async () => {
    for (const kind of CONSENT_KINDS) {
      await open(status(kind));
      press(button(t.decline));
      await stateNow('declined');
      cleanup();
    }
    expect(sent).toEqual(CONSENT_KINDS.map((kind) => ({ kind, textVersion: 1, decision: 'declined' })));
  });

  it('o estado só muda quando a API confirma', async () => {
    await open(status('health', 'granted'));
    let release = () => undefined as void;
    server.use(http.post(API + CONSENTS, async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return HttpResponse.json(status('health', 'revoked'));
    }));
    press(button(t.revoke));
    await waitFor(() => expect(isOff(button(t.revoke))).toBe(true));
    expect(screen.getByText(t.stateNow(t.state.granted))).toBeTruthy();
    release();
    expect(await stateNow('revoked')).toBeTruthy();
  });

  it('mostra o estado da resposta, e não o que o aluno pediu', async () => {
    await open(status('health'));
    server.use(http.post(API + CONSENTS, () => HttpResponse.json(status('health', 'revoked'))));
    press(button(t.grant));
    expect(await stateNow('revoked')).toBeTruthy();
  });

  it.each([
    ['sem internet', () => HttpResponse.error(), `${messages.state.offline} ${t.notConfirmed}`],
    ['erro do servidor', () => refused(500, 'INTERNAL'), messages.state.error],
    ['função desligada', () => refused(403, 'FEATURE_DISABLED'), t.disabled],
  ])('%s: o estado e a escolha continuam, e a tela diz o motivo', async (_, response, text) => {
    await open(status('album', 'granted'));
    press(radio(t.erase));
    server.use(http.post(API + CONSENTS, response));
    press(button(t.revoke));
    await waitFor(() => expect(alerts()).toEqual([text]));
    expect(screen.getByText(t.stateNow(t.state.granted))).toBeTruthy();
    expect(isChecked(radio(t.erase))).toBe(true);
  });

  it('CONSENT_TEXT_STALE recarrega o texto e pede nova leitura', async () => {
    await open(status('health'));
    server.use(
      http.post(API + CONSENTS, () => refused(409, 'CONSENT_TEXT_STALE', [{ currentVersion: 2 }])),
      http.get(API + TEXTS, () => HttpResponse.json(texts(2))),
    );
    press(button(t.grant));
    expect(await screen.findByText('Texto de health, versão 2.')).toBeTruthy();
    expect(alerts()).toEqual([t.outdated]);
    expect(screen.getByText(t.stateNow(t.state.never))).toBeTruthy();
    api(status('health'), 2);
    press(button(t.grant));
    await stateNow('granted');
    expect(sent).toEqual([{ kind: 'health', textVersion: 2, decision: 'granted' }]);
  });

  it('CONSENT_TRANSITION_INVALID lê o estado de novo', async () => {
    await open(status('health'));
    server.use(
      http.post(API + CONSENTS, () => refused(422, 'CONSENT_TRANSITION_INVALID')),
      http.get(API + CONSENTS, () => HttpResponse.json(all(status('health', 'granted')))),
    );
    press(button(t.decline));
    expect(await stateNow('granted')).toBeTruthy();
    expect(alerts()).toEqual([t.changed]);
  });
});

import { act, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '@/api/client';
import { MemoryStore } from '@/core/db/memory-store';
import { FEATURES_KEY, readFeatures, refreshFeatures, type Features } from '@/core/features/features-cache';
import { messages } from '@/core/i18n/messages.pt-BR';
import { ALL } from '@/core/sync/outbox';
import { SyncProvider } from '@/core/sync/sync-provider';
import { packWith, savePack, uuid } from '@/core/sync/testing/harness';
import type { OfflinePack } from '@/core/sync/types';
import { API, expectTouchTargets, refused } from '@/test/screen';
import { server } from '@/test/setup';
import type { MealData, MealDto } from '../meal-store';
import type { MealAnalysis } from './analysis-api';
import { MealAnalysisPanel, type PanelClock } from './analysis-panel';
import { analyzeGate, failureText, MAX_WAIT_MS, POLL_MS, pollStep, SLOW_MS, type MealAiState } from './analysis-state';

// Mesma folga dos testes de refeições (L-124): o React Native na web redesenha devagar com a suíte toda rodando.
configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 20_000 });

const t = messages.mealAnalysis;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const SENTINEL = 'refeicao-sentinela-24ab';

describe('critério 14: analyzeGate', () => {
  const base = { realPhotoAi: true, mealAi: 'granted' as MealAiState, hasPhoto: true, online: true };

  it('mostra o botão só com chave ligada, (b) concedida, foto e internet', () => {
    expect(analyzeGate(base)).toEqual({ show: true });
    expect(analyzeGate({ ...base, realPhotoAi: false })).toEqual({ show: false, reason: 'FLAG_OFF' });
    expect(analyzeGate({ ...base, hasPhoto: false })).toEqual({ show: false, reason: 'NO_PHOTO' });
    expect(analyzeGate({ ...base, online: false })).toEqual({ show: false, reason: 'OFFLINE' });
  });

  it('chave nunca lida (null) não mostra o botão, mesmo com tudo o mais', () => {
    expect(analyzeGate({ ...base, realPhotoAi: null })).toEqual({ show: false, reason: 'UNKNOWN' });
  });

  it.each(['declined', 'revoked', 'none', 'stale'] as const)('(b) em %s não mostra o botão (texto antigo vale como não concedida, L-41)', (mealAi) => {
    expect(analyzeGate({ ...base, mealAi })).toEqual({ show: false, reason: 'CONSENT_MISSING' });
  });

  it('a chave desligada vem antes de todo outro motivo', () => {
    expect(analyzeGate({ realPhotoAi: false, mealAi: 'none', hasPhoto: false, online: false })).toEqual({ show: false, reason: 'FLAG_OFF' });
  });

  it('motivo da falha pelo failureCode; código desconhecido vira "A IA falhou."', () => {
    expect(failureText('AI_BUDGET_EXCEEDED')).toBe('Limite de IA atingido.');
    expect(failureText('AI_USER_LIMIT')).toBe('Você atingiu o limite de análises de hoje. Tente de novo mais tarde.');
    expect(failureText('AI_TIMEOUT')).toBe('A IA demorou demais.');
    expect(failureText('AI_RATE_LIMITED')).toBe('A IA está ocupada. Tente em instantes.');
    expect(failureText('AI_NO_PROVIDER')).toBe('A IA está indisponível no momento.');
    expect(failureText('AI_PROVIDER_CREDIT')).toBe('A IA está indisponível no momento.');
    expect(failureText('AI_INVALID_OUTPUT')).toBe('A IA devolveu uma resposta inválida.');
    expect(failureText('CONSENT_REVOKED')).toBe('A autorização de análise por IA foi desativada.');
    expect(failureText('AI_PROVIDER_ERROR')).toBe('A IA falhou.');
    expect(failureText(null)).toBe('A IA falhou.');
  });

  it('a consulta para em ready, failed ou confirmed e desiste depois de 90 s', () => {
    expect([POLL_MS, SLOW_MS, MAX_WAIT_MS]).toEqual([2_000, 10_000, 90_000]);
    expect(pollStep('pending', 0)).toBe('wait');
    expect(pollStep('pending', MAX_WAIT_MS - 1)).toBe('wait');
    expect(pollStep('pending', MAX_WAIT_MS)).toBe('timeout');
    expect(pollStep('ready', 0)).toBe('ready');
    expect(pollStep('failed', 0)).toBe('failed');
    expect(pollStep('confirmed', 0)).toBe('confirmed');
    expect(pollStep('discarded', 0)).toBe('none');
    expect(pollStep(null, 0)).toBe('none');
  });
});

describe('features-cache', () => {
  let client: ApiClient;
  let store: MemoryStore;
  beforeEach(async () => {
    client = createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' });
    store = new MemoryStore();
    await store.open('aluno-a');
  });

  it('sem leitura nunca feita, null; a leitura guarda o último valor; falha depois mantém o guardado', async () => {
    expect(await readFeatures(store)).toBeNull();
    server.use(http.get(`${API}/v1/features`, () => HttpResponse.json({ realPhotoAi: true, bodyFatEstimate: false })));
    expect(await refreshFeatures(client, store)).toEqual({ realPhotoAi: true, bodyFatEstimate: false });
    expect(await readFeatures(store)).toEqual({ realPhotoAi: true, bodyFatEstimate: false });
    server.use(http.get(`${API}/v1/features`, () => HttpResponse.error()));
    expect(await refreshFeatures(client, store)).toBeNull();
    server.use(http.get(`${API}/v1/features`, () => HttpResponse.json({ realPhotoAi: 'sim' })));
    expect(await refreshFeatures(client, store)).toBeNull();
    expect(await readFeatures(store)).toEqual({ realPhotoAi: true, bodyFatEstimate: false });
    await store.transaction(() => store.put(FEATURES_KEY, '{quebrado'));
    expect(await readFeatures(store)).toBeNull();
  });
});

/** Relógio controlado: `sleep` espera até `tick`, que adianta a hora e solta as esperas. */
function manualClock(start: number) {
  let now = start;
  const waiting: (() => void)[] = [];
  const clock: PanelClock & { sleep: ReturnType<typeof vi.fn> } = {
    now: () => now,
    sleep: vi.fn((_ms: number) => new Promise<void>((done) => void waiting.push(done))),
  };
  const tick = async (ms = POLL_MS) => {
    await waitFor(() => expect(waiting.length).toBeGreaterThan(0));
    now += ms;
    await act(async () => {
      for (const done of waiting.splice(0)) done();
    });
  };
  return { clock, tick };
}

describe('critério 15: painel de análise', () => {
  const A = 'aluno-a';
  const MEAL_ID = uuid(2401);
  const PHOTO_ID = uuid(2402);
  const NOW = Date.parse('2027-03-01T15:00:00.000Z');
  const READY: MealAnalysis = {
    id: uuid(2403), status: 'ready',
    foods: [
      { name: 'Arroz', portion: '4 colheres de sopa', kcal: 200 },
      { name: 'Feijão', portion: '1 concha', kcal: 100 },
      { name: 'Frango grelhado', portion: '1 filé', kcal: 165 },
    ],
    kcalEst: 465, proteinEst: 38, carbsEst: 52, fatEst: 9, marginPct: 25, disclaimerCode: 'ESTIMATE_CHECK_BEFORE_SAVE', failureCode: null,
  };
  const PENDING: MealAnalysis = {
    ...READY, status: 'pending', foods: null, kcalEst: null, proteinEst: null, carbsEst: null, fatEst: null, marginPct: null, disclaimerCode: null,
  };
  const failedWith = (failureCode: string): MealAnalysis => ({ ...PENDING, status: 'failed', failureCode });
  const data = (change: Partial<MealData> = {}): MealData => ({
    eatenAt: '2027-03-01T15:00:00.000Z', kind: 'lunch', description: SENTINEL, kcal: null, proteinG: null, carbsG: null, fatG: null, photoId: PHOTO_ID, ...change,
  });
  const dto = (analysis: MealAnalysis | null, change: Partial<MealDto> = {}): MealDto => ({
    ...data(), id: MEAL_ID, confirmed: true, source: 'manual', rev: 2, analysis, ...change,
  });

  let client: ApiClient;
  let store: MemoryStore;
  let pack: OfflinePack;
  let online: boolean;
  let features: Features | 'error';
  let analysis: MealAnalysis | null;
  let analyzeAnswer: () => Response;
  let confirmAnswer: (body: unknown) => Response;
  let posts: { key: string | null; body: unknown }[];
  let confirms: unknown[];
  let polls: number;
  let packReads: number;
  const handlers = { onConsent: vi.fn(), onManual: vi.fn() };
  const isCurrentUser = (userId: string) => userId === A;
  const settle = () => act(async () => {});
  const panel = (clock?: PanelClock, isAthlete = true) =>
    createElement(SyncProvider, { client, store, userId: A, isCurrentUser, now: () => NOW },
      createElement(MealAnalysisPanel, { client, mealId: MEAL_ID, isAthlete, ...handlers, ...(clock ? { clock } : {}) }));
  const withMealAi = (meal_ai: MealAiState) => {
    const base = packWith();
    pack = { ...base, consents: { ...base.consents, health_diary: 'granted', meal_ai } };
  };
  const putMeal = (change: Partial<MealData> = {}, rev = 2) => store.transaction(() => store.putRow('meal', MEAL_ID, rev, data(change)));
  const analyzeButton = () => screen.queryByRole('button', { name: t.analyze });
  const logs: unknown[][] = [];

  beforeEach(async () => {
    vi.resetAllMocks();
    logs.length = 0;
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logs.push(args));
    }
    client = createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' });
    store = new MemoryStore();
    await store.open(A);
    withMealAi('granted');
    await savePack(store, pack);
    await putMeal();
    online = true;
    features = { realPhotoAi: true, bodyFatEstimate: false };
    analysis = null;
    posts = [];
    confirms = [];
    polls = 0;
    packReads = 0;
    analyzeAnswer = () => {
      analysis = PENDING;
      return HttpResponse.json({ aiRequestId: uuid(2404), analysisId: PENDING.id }, { status: 202 });
    };
    confirmAnswer = () => HttpResponse.json(dto({ ...READY, status: 'confirmed' }, { kcal: 480, proteinG: 40.5, carbsG: 52, fatG: 9, source: 'ai', rev: 3 }));
    const offline = () => HttpResponse.error();
    server.use(
      http.get(`${API}/healthz`, () => (online ? HttpResponse.json({ ok: true }) : offline())),
      http.get(`${API}/v1/athletes/me/offline-pack`, () => {
        packReads += 1;
        return online ? HttpResponse.json(pack, { headers: { ETag: `"${pack.consents.meal_ai}"` } }) : offline();
      }),
      http.post(`${API}/v1/sync/batch`, () => offline()),
      http.get(`${API}/v1/features`, () => (online && features !== 'error' ? HttpResponse.json(features) : offline())),
      http.get(`${API}/v1/athletes/me/meals`, ({ request }) => {
        if (!online) return offline();
        polls += 1;
        expect(new URL(request.url).searchParams.get('mealId')).toBe(MEAL_ID);
        return HttpResponse.json({ items: [dto(analysis)], nextCursor: null });
      }),
      http.post(`${API}/v1/athletes/me/meals/${MEAL_ID}/analysis`, async ({ request }) => {
        posts.push({ key: request.headers.get('Idempotency-Key'), body: await request.json() });
        return analyzeAnswer();
      }),
      http.post(`${API}/v1/athletes/me/meals/${MEAL_ID}/analysis/confirm`, async ({ request }) => {
        const body = await request.json();
        confirms.push(body);
        return confirmAnswer(body);
      }),
    );
  });

  afterEach(() => {
    // Texto, valores e foto da refeição nunca vão para o console.
    const text = JSON.stringify(logs.map((args) => args.map(String)));
    vi.restoreAllMocks();
    for (const secret of [SENTINEL, PHOTO_ID, 'Frango grelhado', '465']) expect(text).not.toContain(secret);
  });

  async function gateText(reason: keyof typeof t.gate) {
    expect(await screen.findByText(t.gate[reason])).toBeTruthy();
    expect(analyzeButton()).toBeNull();
  }

  it('chave desligada: o motivo aparece, não há botão e nada é pedido à API da análise', async () => {
    features = { realPhotoAi: false, bodyFatEstimate: false };
    render(panel());
    await gateText('FLAG_OFF');
    expect(await readFeatures(store)).toEqual(features);
    expect(posts).toEqual([]);
    expect(polls).toBe(0);
  });

  it('chave nunca lida (sem resposta de /v1/features e nada guardado): sem botão', async () => {
    features = 'error';
    render(panel());
    await gateText('UNKNOWN');
    expect(posts).toEqual([]);
  });

  it.each(['none', 'declined', 'revoked', 'stale'] as const)('critério 4b: (b) em %s: sem botão, com o motivo e o atalho à autorização', async (mealAi) => {
    withMealAi(mealAi);
    await savePack(store, pack);
    render(panel());
    await gateText('CONSENT_MISSING');
    await settle();
    fireEvent.click(screen.getByRole('button', { name: t.consentGo }));
    expect(handlers.onConsent).toHaveBeenCalledOnce();
    expectTouchTargets();
  });

  it('refeição sem foto: "Adicione uma foto para analisar."', async () => {
    await putMeal({ photoId: null });
    render(panel());
    await gateText('NO_PHOTO');
  });

  it('sem internet: "A análise precisa de internet." (chave guardada de uma leitura anterior)', async () => {
    await store.transaction(() => store.put(FEATURES_KEY, JSON.stringify({ realPhotoAi: true, bodyFatEstimate: false })));
    online = false;
    render(panel());
    await gateText('OFFLINE');
  });

  it('conta que não é de aluno e refeição que não está no aparelho: o painel não aparece', async () => {
    const { container, unmount } = render(panel(undefined, false));
    await settle();
    expect(container.textContent).toBe('');
    unmount();
    await store.transaction(() => store.delRow('meal', MEAL_ID));
    const other = render(panel());
    await waitFor(() => expect(packReads).toBeGreaterThan(0));
    await settle();
    expect(other.container.textContent).toBe('');
  });

  it('fluxo: POST com Idempotency-Key, consulta a cada 2 s, "Está demorando" depois de 10 s, estimativa, edição e confirmação com a rev nova', async () => {
    const { clock, tick } = manualClock(NOW);
    render(panel(clock));
    const button = await screen.findByRole('button', { name: t.analyze });
    expectTouchTargets();
    await settle();
    fireEvent.click(button);
    expect(await screen.findByText(t.pending)).toBeTruthy();
    expect(posts).toEqual([{ key: expect.stringMatching(UUID), body: {} }]);
    expect(clock.sleep).toHaveBeenCalledWith(POLL_MS);
    const before = polls;
    for (let n = 0; n < 4; n += 1) await tick();
    await waitFor(() => expect(polls).toBe(before + 4));
    expect(screen.queryByText(t.slow)).toBeNull(); // 8 s
    await tick();
    expect(await screen.findByText(t.slow)).toBeTruthy(); // 10 s
    expect(screen.getByRole('button', { name: t.retry })).toBeTruthy();
    expect(clock.sleep.mock.calls.every(([ms]) => ms === POLL_MS)).toBe(true);

    analysis = READY;
    await tick();
    expect(await screen.findByText(t.readyTitle)).toBeTruthy();
    for (const food of READY.foods!) expect(screen.getByText(t.food(food.name, food.portion, food.kcal))).toBeTruthy();
    expect(screen.getByTestId('meal-analysis-totals').textContent).toBe(t.totals(465, '38', '52', '9'));
    expect(screen.getByText('Margem de erro de cerca de 25%')).toBeTruthy();
    expect(screen.getByText('Estimativa, confira antes de salvar.')).toBeTruthy();
    expectTouchTargets();
    // A estimativa ainda não é valor da refeição.
    expect((await store.getRows<MealData>('meal'))[0]).toMatchObject({ rev: 2, data: { kcal: null, proteinG: null } });
    expect(await store.outbox.count()).toBe(0);

    fireEvent.change(screen.getByLabelText(t.fields.kcal), { target: { value: '480' } });
    fireEvent.change(screen.getByLabelText(t.fields.protein), { target: { value: '40,5' } });
    await settle();
    fireEvent.click(screen.getByRole('button', { name: t.confirm }));
    expect(await screen.findByText(t.confirmed)).toBeTruthy();
    expect(confirms).toEqual([{ kcal: 480, proteinG: 40.5, carbsG: 52, fatG: 9 }]);
    const [row] = await store.getRows<MealData & { confirmed: boolean }>('meal');
    expect(row).toMatchObject({ id: MEAL_ID, rev: 3, data: { kcal: 480, proteinG: 40.5, carbsG: 52, fatG: 9, confirmed: true, description: SENTINEL } });
    expect(await store.outbox.count()).toBe(0);
  });

  it('"Tentar de novo" durante a espera recomeça a consulta sem novo POST; 90 s sem resposta mostra "A IA demorou demais."', async () => {
    const { clock, tick } = manualClock(NOW);
    render(panel(clock));
    const button = await screen.findByRole('button', { name: t.analyze });
    await settle();
    fireEvent.click(button);
    for (let n = 0; n < 5; n += 1) await tick();
    const retry = await screen.findByRole('button', { name: t.retry });
    await settle();
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByText(t.slow)).toBeNull());
    expect(posts).toHaveLength(1);
    await tick(MAX_WAIT_MS);
    expect(await screen.findByText('A IA demorou demais.')).toBeTruthy();
    expect(screen.getByText(t.kept)).toBeTruthy();
  });

  it('falha: o motivo e as duas saídas; "Tentar de novo" faz novo POST com outra chave; "Preencher à mão" fecha o aviso', async () => {
    analysis = failedWith('AI_RATE_LIMITED');
    const { clock, tick } = manualClock(NOW);
    render(panel(clock));
    expect((await screen.findByRole('alert')).textContent).toContain('A IA está ocupada. Tente em instantes.');
    expect(screen.getByText(t.kept)).toBeTruthy();
    expectTouchTargets();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: t.retry }));
    expect(await screen.findByText(t.pending)).toBeTruthy();
    analysis = failedWith('CONSENT_REVOKED');
    await tick();
    expect(await screen.findByText('A autorização de análise por IA foi desativada.')).toBeTruthy();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: t.retry }));
    await screen.findByText(t.pending);
    expect(posts).toHaveLength(2);
    expect(posts[0]!.key).not.toBe(posts[1]!.key);
    analysis = failedWith('AI_TIMEOUT');
    await tick();
    await screen.findByText('A IA demorou demais.');
    await settle();
    fireEvent.click(screen.getByRole('button', { name: t.manual }));
    expect(handlers.onManual).toHaveBeenCalledOnce();
    expect(await screen.findByRole('button', { name: t.analyze })).toBeTruthy();
    // A refeição e a foto continuam.
    expect((await store.getRows<MealData>('meal'))[0]).toMatchObject({ rev: 2, data: { photoId: PHOTO_ID, description: SENTINEL } });
  });

  it.each([
    [402, 'AI_BUDGET_EXCEEDED', 'Limite de IA atingido.'],
    [429, 'AI_USER_LIMIT', 'Você atingiu o limite de análises de hoje. Tente de novo mais tarde.'],
  ])('recusa %s %s da rota 86 mostra o motivo, sem consulta', async (status, code, text) => {
    analyzeAnswer = () => refused(status, code);
    render(panel(manualClock(NOW).clock));
    const button = await screen.findByRole('button', { name: t.analyze });
    const before = polls;
    await settle();
    fireEvent.click(button);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.getByRole('button', { name: t.manual })).toBeTruthy();
    expect(polls).toBe(before);
  });

  it('a API manda: FEATURE_DISABLED esconde o botão; CONSENT_REQUIRED pede a autorização e lê o pacote de novo', async () => {
    analyzeAnswer = () => refused(403, 'FEATURE_DISABLED');
    const first = render(panel());
    let button = await screen.findByRole('button', { name: t.analyze });
    await settle();
    fireEvent.click(button);
    await gateText('FLAG_OFF');
    first.unmount();

    analyzeAnswer = () => refused(403, 'CONSENT_REQUIRED', [{ kinds: ['meal_ai'] }]);
    render(panel());
    button = await screen.findByRole('button', { name: t.analyze });
    const reads = packReads;
    await settle();
    fireEvent.click(button);
    await gateText('CONSENT_MISSING');
    await waitFor(() => expect(packReads).toBeGreaterThan(reads));
  });

  it('CONFLICT (análise já em andamento) passa a acompanhar a análise aberta', async () => {
    analyzeAnswer = () => refused(409, 'CONFLICT');
    analysis = null;
    const { clock, tick } = manualClock(NOW);
    render(panel(clock));
    const button = await screen.findByRole('button', { name: t.analyze });
    await settle();
    fireEvent.click(button);
    expect(await screen.findByText(t.pending)).toBeTruthy();
    analysis = READY;
    await tick();
    expect(await screen.findByText(t.readyTitle)).toBeTruthy();
  });

  it('ao abrir, uma análise pending é acompanhada e uma ready já aparece para conferir', async () => {
    analysis = READY;
    const view = render(panel());
    expect(await screen.findByText(t.readyTitle)).toBeTruthy();
    view.unmount();
    analysis = PENDING;
    render(panel(manualClock(NOW).clock));
    expect(await screen.findByText(t.pending)).toBeTruthy();
  });

  it('"Confirmar" e "Analisar" ficam desligados com operação da refeição na fila, com o aviso', async () => {
    await store.transaction(() => store.outbox.push({ entity: 'meal', id: MEAL_ID, rev: 3, payload: JSON.stringify({ deleted: false, data: data({ kcal: 10 }) }) }));
    // O envio falha no servidor (a API responde): o item fica na fila e o aparelho continua com internet.
    server.use(http.post(`${API}/v1/sync/batch`, () => refused(500, 'INTERNAL')));
    analysis = READY;
    const view = render(panel());
    await screen.findByText(t.readyTitle);
    await waitFor(() => expect(screen.getByRole('button', { name: t.confirm }).getAttribute('aria-disabled')).toBe('true'));
    expect(screen.getByText(t.waitSync)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t.confirm }));
    await settle();
    expect(confirms).toEqual([]);
    view.unmount();
    analysis = null;
    render(panel());
    await screen.findByText(t.waitSync);
    expect(screen.getByRole('button', { name: t.analyze }).getAttribute('aria-disabled')).toBe('true');
    expect((await store.outbox.peek(ALL)).map(({ id }) => id)).toEqual([MEAL_ID]);
  });

  it('confirmação: valor fora do limite não sai; estimativa vencida (409) e autorização revogada (403) dizem o motivo', async () => {
    analysis = READY;
    const view = render(panel());
    await screen.findByText(t.readyTitle);
    fireEvent.change(screen.getByLabelText(t.fields.kcal), { target: { value: '10001' } });
    fireEvent.change(screen.getByLabelText(t.fields.fat), { target: { value: '' } });
    await settle();
    fireEvent.click(screen.getByRole('button', { name: t.confirm }));
    expect(await screen.findByText(messages.meals.errors.kcal)).toBeTruthy();
    expect(screen.getByText(messages.meals.errors.grams)).toBeTruthy();
    expect(confirms).toEqual([]);

    confirmAnswer = () => refused(409, 'CONFLICT');
    fireEvent.change(screen.getByLabelText(t.fields.kcal), { target: { value: '465' } });
    fireEvent.change(screen.getByLabelText(t.fields.fat), { target: { value: '9' } });
    await settle();
    fireEvent.click(screen.getByRole('button', { name: t.confirm }));
    expect(await screen.findByText(t.gone)).toBeTruthy();
    view.unmount();

    confirmAnswer = () => refused(403, 'CONSENT_REQUIRED', [{ kinds: ['meal_ai'] }]);
    render(panel());
    await screen.findByText(t.readyTitle);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: t.confirm }));
    await gateText('CONSENT_MISSING');
    expect((await store.getRows<MealData>('meal'))[0]).toMatchObject({ rev: 2, data: { kcal: null } });
  });

  it('os seis estados: vazio, carregando, erro, sem internet, sem acesso e autorização', async () => {
    const check = async (setup: () => Promise<void> | void, expected: string) => {
      await setup();
      const view = render(panel(manualClock(NOW).clock));
      expect(await screen.findByText(expected)).toBeTruthy();
      view.unmount();
    };
    await check(() => putMeal({ photoId: null }), t.gate.NO_PHOTO); // vazio
    await check(async () => {
      await putMeal();
      analysis = PENDING;
    }, t.pending); // carregando
    await check(() => void (analysis = failedWith('AI_INVALID_OUTPUT')), 'A IA devolveu uma resposta inválida.'); // erro
    await check(async () => {
      await store.transaction(() => store.put(FEATURES_KEY, JSON.stringify({ realPhotoAi: true, bodyFatEstimate: false })));
      online = false;
    }, t.gate.OFFLINE); // sem internet
    await check(() => {
      online = true;
      features = { realPhotoAi: false, bodyFatEstimate: false };
    }, t.gate.FLAG_OFF); // sem acesso ao recurso
    await check(async () => {
      features = { realPhotoAi: true, bodyFatEstimate: false };
      withMealAi('revoked');
      await savePack(store, pack);
    }, t.gate.CONSENT_MISSING); // autorização
  });
});

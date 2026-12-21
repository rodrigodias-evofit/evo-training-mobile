import { act, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '@/api/client';
import type { PdfApi } from '@/core/api/pdf-api';
import { MemoryStore } from '@/core/db/memory-store';
import { messages } from '@/core/i18n/messages.pt-BR';
import { SyncEngine } from '@/core/sync/engine';
import { FakeSyncServer } from '@/core/sync/testing/fake-sync-server';
import { SYNC_KEYS } from '@/core/sync/outbox';
import { PACK_KEYS } from '@/core/sync/pack';
import { SyncProvider } from '@/core/sync/sync-provider';
import { packWith, uuid } from '@/core/sync/testing/harness';
import type { OfflinePack } from '@/core/sync/types';
import { API, button, itHasTheSixStates, press, type } from '@/test/screen';
import { server } from '@/test/setup';
import { FinishForm } from './components/FinishForm';
import { PainForm } from './components/PainForm';
import { TodayTraining } from './components/DayView';
import { withOfflinePack } from './offline-week';
import { createRecorder } from './recorder';
import type { WeekSource } from './week-view/api';
import { block, currentWeek, day, item, NO_WEEK, week } from './week-view/testing';
import { WeekProvider } from './week-view/week-provider';

vi.mock('expo-file-system', () => ({ File: class {}, Paths: {} }));
vi.mock('expo-sharing', () => ({ isAvailableAsync: async () => false, shareAsync: async () => undefined }));

const A = 'aluno-a';
const t = messages.training;
const PATH = '/v1/athletes/me/weeks/current';
let client: ApiClient;
let store: MemoryStore;
let pack: OfflinePack;
const isCurrentUser = (userId: string) => userId === A;
const onConsent = vi.fn();
const pdf: PdfApi = { meta: async () => ({ status: 'network' }), file: async () => ({ ok: false, offline: true }) };
const wrapSource = (base: WeekSource) => withOfflinePack(base, { store, userId: A, isCurrentUser, now: Date.now });

const providers = (child: ReactElement) =>
  createElement(SyncProvider, { client, store, userId: A, isCurrentUser },
    createElement(WeekProvider, { client, store, userId: A, isCurrentUser, wrapSource }, child));
const today = () => providers(createElement(TodayTraining, { onConsent, onOpenPending: vi.fn(), onStart: vi.fn(), pdf }));

beforeEach(async () => {
  vi.resetAllMocks();
  client = createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' });
  store = new MemoryStore();
  await store.open(A);
  pack = packWith();
  server.use(
    http.get(`${API}/healthz`, () => HttpResponse.json({ ok: true })),
    http.get(`${API}/v1/athletes/me/offline-pack`, () => HttpResponse.json(pack, { headers: { ETag: '"p1"' } })),
    http.post(`${API}/v1/sync/batch`, async ({ request }) => {
      const { ops } = (await request.json()) as { ops: { seq: number; entity: string; id: string; rev: number }[] };
      return HttpResponse.json({ results: ops.map(({ seq, entity, id, rev }) => ({ seq, entity, id, result: 'applied', action: 'remove', serverRev: rev })) });
    }),
  );
});

describe('aba "Hoje" com o treino, no primeiro uso (sem pacote no aparelho)', () => {
  beforeEach(() => void server.use(http.get(`${API}/v1/athletes/me/offline-pack`, () => HttpResponse.error())));
  itHasTheSixStates({
    path: PATH, makeScreen: today, onConsent, offlineHelp: messages.week.offline,
    empty: { body: NO_WEEK, text: 'Nenhuma semana publicada.' },
    full: { body: currentWeek(), text: t.start },
  });
});

describe('aba "Hoje" com o treino', () => {
  it('critério 12c: sem semana e com sessão registrada, mostra o último treino', async () => {
    pack = packWith({
      recentSessions: [{
        id: uuid(1), weekVersionId: uuid(800), dayIndex: 2, startedAt: '2030-01-08T10:00:00Z', finishedAt: '2030-01-08T11:00:00Z', effortRpe: 7,
        sets: [{ id: uuid(2), weekItemId: null, exerciseId: uuid(600), setNo: 1, loadKg: 60, reps: 5, rpe: 8, done: true, performedAt: '2030-01-08T10:10:00Z', receivedAt: '2030-01-08T10:11:00Z' }],
      }],
    });
    server.use(http.get(API + PATH, () => HttpResponse.json(NO_WEEK)));
    render(today());
    expect(await screen.findByText(t.lastWorkoutTitle)).toBeTruthy();
    expect(screen.getByText('Nenhuma semana publicada.')).toBeTruthy();
  });

  it('sem internet, a semana vem do pacote e a tela diz que o dia vem do relógio do aparelho', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-09T15:00:00Z') });
    pack = packWith({ weeks: { current: week(), next: null } });
    await store.transaction(async () => {
      await store.put(PACK_KEYS.pack, JSON.stringify(pack));
      await store.put(SYNC_KEYS.owner, A);
    });
    server.use(http.get(API + PATH, () => HttpResponse.error()), http.get(`${API}/v1/athletes/me/offline-pack`, () => HttpResponse.error()));
    render(today());
    expect(await screen.findByText(t.deviceClock)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Dia 3: quarta-feira, 09/01/2030' })).toBeTruthy();
    vi.useRealTimers();
  });
});

describe('fim do treino e dor', () => {
  async function openSessionWith(sets: number) {
    let nextId = 4000;
    const deps = { store, now: Date.now, newId: () => uuid(nextId++), deviceId: uuid(999) };
    const engine = new SyncEngine({ ...deps, api: new FakeSyncServer(), sessionUserId: () => A });
    const recorder = createRecorder({ ...deps, engine });
    const id = await recorder.startSession(3, uuid(800));
    for (let i = 1; i <= sets; i++) await recorder.saveSet({ sessionId: id, weekItemId: uuid(700), exerciseId: uuid(600), setNo: i, loadKg: 50, reps: 5, rpe: 8, done: true });
    return id;
  }
  const finishedAt = async (id: string) => ((await store.getRows<{ finishedAt: string | null }>('session')).find((row) => row.id === id)?.data.finishedAt ?? null);

  it('Hoje mostra as séries salvas e o tempo previsto na ficha sem criar outra sessão', async () => {
    await openSessionWith(2);
    expect(await store.getRows('set')).toHaveLength(2);
    const items = [item({ id: uuid(700), sets: 2 }), item({ id: uuid(701), sets: 1 })];
    const current = week({ days: [day(3, { blocks: [block({ items })] })] });
    pack = { ...pack, profile: { ...pack.profile, minutesPerSession: 40 } };
    server.use(http.get(API + PATH, () => HttpResponse.json(currentWeek({ current }))));
    render(today());
    expect(await screen.findByText('1 de 2 exercícios')).toBeTruthy();
    expect(await screen.findByText('~40 min')).toBeTruthy();
    expect(await screen.findByText(t.resume)).toBeTruthy();
    expect(screen.getByText('50%')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50');
    expect(await store.getRows('session')).toHaveLength(1);
  });

  it('abrir o treino sem registrar séries preserva o progresso anterior em Hoje', async () => {
    await openSessionWith(0);
    const current = week({ days: [day(3, { blocks: [block({ items: [item({ id: uuid(700), sets: 1 })] })] })] });
    pack = packWith({ recentSessions: [{
      id: uuid(1), weekVersionId: current.versionId, dayIndex: 3, startedAt: '2030-01-09T10:00:00Z', finishedAt: '2030-01-09T11:00:00Z', effortRpe: 7,
      sets: [{ id: uuid(2), weekItemId: uuid(700), exerciseId: uuid(600), setNo: 1, loadKg: 60, reps: 5, rpe: 8, done: true, performedAt: '2030-01-09T10:10:00Z', receivedAt: '2030-01-09T10:11:00Z' }],
    }] });
    server.use(http.get(API + PATH, () => HttpResponse.json(currentWeek({ current }))));
    render(today());
    expect(await screen.findByText('100%')).toBeTruthy();
  });

  it('critério 12c: sem série, "Finalizar" pergunta; só "Finalizar assim mesmo" finaliza', async () => {
    const id = await openSessionWith(0);
    const onDone = vi.fn();
    render(providers(createElement(FinishForm, { sessionId: id, onDone })));
    expect(await screen.findByText(t.noteHelp)).toBeTruthy();
    press(await screen.findByRole('button', { name: t.finishButton }));
    expect(await screen.findByText(t.noSets)).toBeTruthy();
    press(button(t.backToSets));
    expect(await finishedAt(id)).toBeNull();
    press(button(t.finishButton));
    press(await screen.findByRole('button', { name: t.finishAnyway }));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(await finishedAt(id)).not.toBeNull();
  });

  it('critério 12c: com 1 série salva, finaliza direto; nota acima de 500 é recusada', async () => {
    const id = await openSessionWith(1);
    const onDone = vi.fn();
    render(providers(createElement(FinishForm, { sessionId: id, onDone })));
    await screen.findByText(t.noteHelp);
    type(t.note, 'a'.repeat(501));
    press(button(t.finishButton));
    expect(await screen.findByText(t.fields.note)).toBeTruthy();
    type(t.note, 'Treino bom.');
    type(t.effort, '7,5');
    press(button(t.finishButton));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(screen.queryByText(t.noSets)).toBeNull();
  });

  it('critério 9 na tela: sem a autorização, só o texto de segurança e "Entendi", sem campo de nota', async () => {
    pack = packWith({ health: 'none' });
    const onClose = vi.fn();
    render(providers(createElement(PainForm, { sessionId: uuid(1), exerciseId: uuid(600), onClose })));
    expect(await screen.findByText('Pare o exercício e fale direto com o seu treinador. Se a dor continuar, procure atendimento de saúde.')).toBeTruthy();
    await act(async () => undefined);
    expect(screen.queryByLabelText(t.painNote)).toBeNull();
    press(button(t.understood));
    expect(onClose).toHaveBeenCalledOnce();
    expect(await store.getRows('pain_alert')).toEqual([]);
    expect(await store.outbox.count()).toBe(0);
  });
});

import { render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '@/api/client';
import type { LocalStore } from '@/core/db/local-store';
import { MemoryStore } from '@/core/db/memory-store';
import { messages } from '@/core/i18n/messages.pt-BR';
import { SyncEngine } from '@/core/sync/engine';
import { ALL, listDead, markDeadNote, SYNC_KEYS } from '@/core/sync/outbox';
import { PACK_KEYS } from '@/core/sync/pack';
import { SyncProvider } from '@/core/sync/sync-provider';
import { FakeSyncServer } from '@/core/sync/testing/fake-sync-server';
import { packWith, STORES, USER_A, uuid } from '@/core/sync/testing/harness';
import type { SyncApi } from '@/core/sync/types';
import { API, button, expectTouchTargets, isOff, itHasTheSixStates, press, radio, type } from '@/test/screen';
import { server } from '@/test/setup';
import { FIELDS_OF, formatTime, parseTime, readResult, type ResultInput, type WodResultData } from './result-parse';
import { WodDetailScreen, WodListScreen } from './screens';
import { createWodApi, type AthleteWod, type AthleteWodResult } from './wod-api';
import { createWodRecorder } from './wod-recorder';
import { readLocal, resultView, WOD_RESULT } from './wod-store';

vi.mock('expo-file-system', () => ({ File: class {}, Paths: {} }));
vi.mock('expo-sharing', () => ({ isAvailableAsync: async () => false, shareAsync: async () => undefined }));
// A tela usa o índice público do treino, que também exporta as telas com `expo-router`.
vi.mock('expo-router', () => ({ useFocusEffect: () => undefined }));

const t = messages.wod;
const WOD = uuid(77);
const NOW = Date.parse('2027-03-01T12:00:00.000Z');

describe('critério 18: regras locais do formulário', () => {
  it('parseTime aceita 1:05 e 12:00 e recusa 0:00, 1:60, abc e 601:00', () => {
    expect(parseTime('1:05')).toBe(65_000);
    expect(parseTime('12:00')).toBe(720_000);
    expect(parseTime('600:00')).toBe(36_000_000);
    for (const bad of ['0:00', '1:60', 'abc', '601:00', '1:5', '']) expect(parseTime(bad), bad).toBeNull();
    expect(formatTime(65_000)).toBe('1:05');
  });

  const input = (change: Partial<ResultInput>): ResultInput => ({ scale: 'rx', resultKind: 'time', time: '', rounds: '', extraReps: '', loadKg: '', ...change });

  it('cada tipo usa só os campos dele; os outros vão nulos', () => {
    expect(FIELDS_OF).toEqual({ time: ['time'], rounds_reps: ['rounds', 'extraReps'], load: ['loadKg'] });
    const all = { time: '10:00', rounds: '5', extraReps: '3', loadKg: '60' };
    expect(readResult(input({ resultKind: 'time', ...all }), ['time'])).toEqual({ ok: true, value: { scale: 'rx', resultKind: 'time', timeMs: 600_000, rounds: null, extraReps: null, loadKg: null } });
    expect(readResult(input({ resultKind: 'rounds_reps', ...all }), ['rounds_reps'])).toEqual({ ok: true, value: { scale: 'rx', resultKind: 'rounds_reps', timeMs: null, rounds: 5, extraReps: 3, loadKg: null } });
    expect(readResult(input({ resultKind: 'load', ...all, loadKg: '62,5' }), ['load', 'rounds_reps'])).toEqual({ ok: true, value: { scale: 'rx', resultKind: 'load', timeMs: null, rounds: null, extraReps: null, loadKg: 62.5 } });
  });

  it('recusa no campo: sem escala, tipo fora da lista, rodadas 1000, repetição -1, carga 1000', () => {
    expect(readResult(input({ scale: null, time: '1:00' }), ['time'])).toEqual({ ok: false, errors: { scale: t.fields.scale } });
    expect(readResult(input({ resultKind: 'load', loadKg: '10' }), ['time'])).toEqual({ ok: false, errors: { kind: t.fields.kind } });
    expect(readResult(input({ resultKind: 'rounds_reps', rounds: '1000', extraReps: '-1' }), ['rounds_reps']))
      .toEqual({ ok: false, errors: { rounds: t.fields.rounds, extraReps: t.fields.extraReps } });
    expect(readResult(input({ resultKind: 'load', loadKg: '1000' }), ['load'])).toEqual({ ok: false, errors: { loadKg: t.fields.loadKg } });
    expect(readResult(input({ time: '0:00' }), ['time'])).toEqual({ ok: false, errors: { time: t.fields.time } });
  });
});

/** Servidor da rota 64 com a regra do `wod_result`: um resultado ativo por aluno e WOD; outro id recebe DUPLICATE_RESULT. */
class WodSyncServer implements SyncApi {
  readonly inner = new FakeSyncServer();
  private readonly duplicates = new Set<string>();
  async postBatch(body: Parameters<SyncApi['postBatch']>[0]) {
    for (const op of body.ops) {
      if (op.entity !== WOD_RESULT || op.deleted) continue;
      const { wodId } = op.data as WodResultData;
      const other = this.inner.live(WOD_RESULT).some((row) => row.id !== op.id && (row.data as WodResultData).wodId === wodId);
      if (other) {
        this.inner.reject.set(op.id, 'DUPLICATE_RESULT');
        this.duplicates.add(op.id);
      } else if (this.duplicates.delete(op.id)) this.inner.reject.delete(op.id);
    }
    return this.inner.postBatch(body);
  }
  /** O resultado ativo do aluno, como `myResult` do pacote seguinte. */
  myResult(): AthleteWodResult | null {
    const [row] = this.inner.live(WOD_RESULT);
    if (!row) return null;
    const { wodId: _wod, ...value } = row.data as WodResultData;
    return { id: row.id, rev: row.rev, ...value };
  }
}

const timeResult = (timeMs: number) => ({ scale: 'rx' as const, resultKind: 'time' as const, timeMs, rounds: null, extraReps: null, loadKg: null });

async function device(makeStore: () => LocalStore, api: SyncApi, n: number) {
  const store = makeStore();
  await store.open(USER_A);
  await store.transaction(() => store.put(SYNC_KEYS.owner, USER_A));
  let k = 0;
  const engine = new SyncEngine({
    store, api, now: () => NOW, newId: () => uuid(n * 1000 + ++k), deviceId: uuid(n), sessionUserId: () => USER_A, rnd: () => 0.5,
  });
  const recorder = createWodRecorder({ engine, store, now: () => NOW, newId: () => uuid(n * 1000 + 500 + ++k) });
  const view = async (myResult: AthleteWodResult | null) => resultView({ id: WOD, myResult }, await readLocal(store, myResult ? [myResult.id] : []));
  return { store, engine, recorder, view };
}

describe.each(STORES)('critérios 18 e 18b: gravação por engine.record (%s)', (_, makeStore) => {
  it('salvar grava rev 1; duas edições sem internet viram uma operação com rev 3 e o conteúdo mais novo', async () => {
    const api = new WodSyncServer();
    const a = await device(makeStore, api, 1);
    const id = await a.recorder.save(WOD, timeResult(600_000), null);
    let [op] = await a.store.outbox.peek(ALL);
    expect(op).toMatchObject({ entity: WOD_RESULT, id, rev: 1 });
    expect((await a.view(null)).shown).toMatchObject({ id, rev: 1, source: 'local', value: { timeMs: 600_000 } });

    const first = (await a.view(null)).shown;
    await a.recorder.save(WOD, timeResult(590_000), first);
    await a.recorder.save(WOD, timeResult(580_000), (await a.view(null)).shown);
    const items = await a.store.outbox.peek(ALL);
    expect(items).toHaveLength(1);
    [op] = items;
    expect(op).toMatchObject({ id, rev: 3 });
    expect(JSON.parse(op?.payload ?? '{}')).toEqual({ deleted: false, data: { wodId: WOD, ...timeResult(580_000), performedAt: new Date(NOW).toISOString() } });

    await a.engine.flush();
    expect(api.myResult()).toMatchObject({ id, rev: 3, timeMs: 580_000 });
  });

  it('apagar um resultado ainda não enviado grava a operação de apagar com rev maior', async () => {
    const a = await device(makeStore, new WodSyncServer(), 1);
    const id = await a.recorder.save(WOD, timeResult(600_000), null);
    const shown = (await a.view(null)).shown;
    if (!shown) throw new Error('sem resultado');
    await a.recorder.remove(WOD, shown);
    const items = await a.store.outbox.peek(ALL);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id, rev: 2 });
    expect(JSON.parse(items[0]?.payload ?? '{}').deleted).toBe(true);
    expect((await a.view(null)).shown).toBeNull();
  });

  it('editar um resultado que só o servidor tem usa o id do servidor com rev do servidor + 1', async () => {
    const api = new WodSyncServer();
    const a = await device(makeStore, api, 1);
    const b = await device(makeStore, api, 2);
    await a.recorder.save(WOD, timeResult(600_000), null);
    await a.engine.flush();
    const mine = api.myResult();
    const shown = (await b.view(mine)).shown;
    expect(shown).toMatchObject({ id: mine?.id, source: 'server' });
    await b.recorder.save(WOD, timeResult(500_000), shown);
    expect((await b.store.outbox.peek(ALL))[0]).toMatchObject({ id: mine?.id, rev: 2 });
    await b.engine.flush();
    expect(api.myResult()).toMatchObject({ id: mine?.id, rev: 2, timeMs: 500_000 });
  });

  it('critério 18b: DUPLICATE_RESULT guarda o valor; "Usar o meu" grava edição do id do servidor com rev + 1, que o servidor aplica', async () => {
    const api = new WodSyncServer();
    const a = await device(makeStore, api, 1);
    const b = await device(makeStore, api, 2);
    const idA = await a.recorder.save(WOD, timeResult(600_000), null);
    await a.engine.flush();
    const idB = await b.recorder.save(WOD, timeResult(540_000), null);
    expect(idB).not.toBe(idA);
    await b.engine.flush();

    const [note] = await listDead(b.store);
    expect(note).toMatchObject({ entity: WOD_RESULT, id: idB, reason: 'DUPLICATE_RESULT' });
    // Nada some antes da escolha: a linha local continua com o valor digitado.
    expect(await b.store.getRows(WOD_RESULT)).toEqual([expect.objectContaining({ id: idB, data: expect.objectContaining({ timeMs: 540_000 }) })]);

    const server = api.myResult();
    const view = await b.view(server);
    expect(view.conflict).toMatchObject({ local: { id: idB, data: { timeMs: 540_000 } }, server: { id: idA, rev: 1, timeMs: 600_000 } });
    if (!view.conflict) throw new Error('sem conflito');
    await b.recorder.useMine(view.conflict);
    expect(await b.store.outbox.peek(ALL)).toEqual([expect.objectContaining({ entity: WOD_RESULT, id: idA, rev: 2 })]);
    expect(await listDead(b.store)).toEqual([]);
    expect((await b.store.getRows(WOD_RESULT)).map(({ id }) => id)).toEqual([idA]);

    const outcome = await b.engine.flush();
    expect(outcome.acked).toBe(1);
    expect(api.myResult()).toMatchObject({ id: idA, rev: 2, timeMs: 540_000 });
    expect(api.inner.duplicatesApplied()).toBe(0);
  });

  it('critério 18b: "Manter o do servidor" apaga só a linha local e a nota; nada é enviado', async () => {
    const api = new WodSyncServer();
    const a = await device(makeStore, api, 1);
    const b = await device(makeStore, api, 2);
    await a.recorder.save(WOD, timeResult(600_000), null);
    await a.engine.flush();
    await b.recorder.save(WOD, timeResult(540_000), null);
    await b.engine.flush();
    const sent = api.inner.batches.length;
    const view = await b.view(api.myResult());
    if (!view.conflict) throw new Error('sem conflito');
    await b.recorder.keepServer(view.conflict);
    expect(await b.store.getRows(WOD_RESULT)).toEqual([]);
    expect(await listDead(b.store)).toEqual([]);
    expect(await b.store.outbox.count()).toBe(0);
    await b.engine.flush();
    expect(api.inner.batches.length).toBe(sent);
    expect((await b.view(api.myResult())).shown).toMatchObject({ source: 'server', value: { timeMs: 600_000 } });
  });

  it('VALIDATION fica em "precisa de atenção" com o valor local à vista', async () => {
    const api = new WodSyncServer();
    const a = await device(makeStore, api, 1);
    const id = await a.recorder.save(WOD, timeResult(600_000), null);
    api.inner.reject.set(id, 'PERMISSION');
    await a.engine.flush();
    expect((await a.view(null)).attention).toMatchObject({ reason: 'PERMISSION', local: { id, data: { timeMs: 600_000 } } });
  });
});

// ---------- Telas ----------

const A = 'aluno-a';
const PATH = '/v1/athletes/me/wods';
let client: ApiClient;
let store: MemoryStore;

const movement = (n: number, name: string, extra: object = {}) => ({
  id: uuid(300 + n), position: n, exerciseId: uuid(400 + n), exerciseName: name, videoQuery: name, reps: 21, durationSec: null, distanceM: null, calories: null,
  rxText: '43 kg', scaledExerciseId: null, scaledExerciseName: null, scaledText: '20 kg', ...extra,
});
const wod = (change: Partial<AthleteWod> = {}): AthleteWod => ({
  id: WOD, title: 'Fran de teste', format: 'ladder_21_15_9', formatParams: { minutes: null, rounds: null, step: null, everyMin: null, times: null },
  timeCapSec: 600, modality: 'trio', pairSplit: null, state: 'published', cohortName: null, notes: null, publishedAt: '2027-03-01T10:00:00.000Z',
  createdAt: '2027-03-01T09:00:00.000Z', updatedAt: '2027-03-01T10:00:00.000Z', footerSplit: '7 por atleta',
  blocks: [{ id: uuid(200), position: 0, title: null, description: null, movements: [movement(1, 'Thruster'), movement(2, 'Barra fixa', { rxText: null })] }],
  allowedResultKinds: ['time'], myResult: null, pdf: { status: 'ready' }, ...change,
});
const BOARD = {
  wodId: WOD,
  groups: [{ scale: 'rx', resultKind: 'time', entries: [{ position: 1, athleteId: uuid(900), athleteName: 'Aluno Exemplo', isMe: true, timeMs: 300_000, rounds: null, extraReps: null, loadKg: null, performedAt: '2027-03-01T10:30:00.000Z' }] }],
};

const isCurrentUser = (userId: string) => userId === A;
const withSync = (child: ReactElement) => createElement(SyncProvider, { client, store, userId: A, isCurrentUser }, child);
const onConsent = vi.fn();
const listScreen = () => withSync(createElement(WodListScreen, { api: createWodApi(client), onOpen: vi.fn(), onConsent, onOpenPending: vi.fn() }));
const detailScreen = () => withSync(createElement(WodDetailScreen, { api: createWodApi(client), wodId: WOD, onConsent, onOpenPending: vi.fn(), onOpenSheet: vi.fn() }));

beforeEach(async () => {
  vi.resetAllMocks();
  client = createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' });
  store = new MemoryStore();
  await store.open(A);
  server.use(
    http.get(`${API}/healthz`, () => HttpResponse.json({ ok: true })),
    // O pacote existe, mas sem a seção `wods`: sem a rota 83, a tela não tem de onde ler a lista.
    http.get(`${API}/v1/athletes/me/offline-pack`, () => HttpResponse.json(packWith(), { headers: { ETag: '"p1"' } })),
    http.post(`${API}/v1/sync/batch`, () => HttpResponse.error()),
    http.get(`${API}/v1/wods/${WOD}/board`, () => HttpResponse.json(BOARD)),
  );
});

describe('critério 20: lista de WOD, seis estados', () => {
  itHasTheSixStates({
    path: PATH, makeScreen: listScreen, onConsent, offlineHelp: t.offline,
    empty: { body: { items: [] }, text: t.empty },
    full: { body: { items: [wod()] }, text: 'Fran de teste' },
  });
});

describe('critério 20: detalhe do WOD, seis estados', () => {
  itHasTheSixStates({
    path: PATH, makeScreen: detailScreen, onConsent, offlineHelp: t.offline,
    empty: { body: { items: [] }, text: t.gone },
    full: { body: { items: [wod()] }, text: 'Fran de teste' },
  });
});

describe('telas do WOD', () => {
  it('sem internet, a lista vem do pacote guardado, do mais novo ao mais velho, com o selo do resultado', async () => {
    const older = wod({ id: uuid(78), title: 'WOD antigo', publishedAt: '2027-02-20T10:00:00.000Z', myResult: { id: uuid(79), rev: 1, ...timeResult(400_000), performedAt: '2027-02-20T11:00:00.000Z' } });
    await store.transaction(async () => {
      await store.put(PACK_KEYS.pack, JSON.stringify({ ...packWith(), wods: [older, wod()] }));
      await store.put(SYNC_KEYS.owner, A);
    });
    server.use(http.get(API + PATH, () => HttpResponse.error()), http.get(`${API}/v1/athletes/me/offline-pack`, () => HttpResponse.error()));
    render(listScreen());
    expect(await screen.findByText(t.offlineList)).toBeTruthy();
    const links = screen.getAllByRole('link').map((link) => link.getAttribute('aria-label'));
    expect(links[0]).toContain('Fran de teste');
    expect(links[1]).toContain('WOD antigo');
    expect(links[1]).toContain(t.recorded);
    expect(links[0]).not.toContain(t.recorded);
  });

  it('quadro: colegas chegam com athleteId null; cada linha aparece uma vez e a chave não repete (empate na posição incluído)', async () => {
    const row = (position: number, athleteId: string | null, athleteName: string | null, isMe: boolean, timeMs: number) =>
      ({ position, athleteId, athleteName, isMe, timeMs, rounds: null, extraReps: null, loadKg: null, performedAt: '2027-03-01T10:30:00.000Z' });
    server.use(
      http.get(API + PATH, () => HttpResponse.json({ items: [wod()] })),
      http.get(`${API}/v1/wods/${WOD}/board`, () => HttpResponse.json({
        wodId: WOD,
        groups: [
          { scale: 'rx', resultKind: 'time', entries: [row(1, uuid(900), 'Aluno Exemplo', true, 300_000), row(2, null, 'Colega Exemplo', false, 310_000), row(2, null, null, false, 310_000)] },
          { scale: 'scaled', resultKind: 'time', entries: [row(1, null, null, false, 400_000)] },
        ],
      })),
    );
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      render(detailScreen());
      expect(await screen.findByText(`1º ${t.boardMe}: 5:00`)).toBeTruthy();
      expect(screen.getByText('2º Colega Exemplo: 5:10')).toBeTruthy();
      expect(screen.getByText(`2º ${t.boardHidden}: 5:10`)).toBeTruthy();
      expect(screen.getByText(`1º ${t.boardHidden}: 6:40`)).toBeTruthy();
      expect(errors.mock.calls.flat().join(' ')).not.toMatch(/same key/);
    } finally {
      errors.mockRestore();
    }
  });

  it('detalhe: formato, tempo limite, modalidade, Rx e escalado, rodapé; o formulário só tem os campos do tipo; quadro e PDF', async () => {
    server.use(
      http.get(API + PATH, () => HttpResponse.json({ items: [wod({ allowedResultKinds: ['load', 'rounds_reps'] })] })),
      http.get(`${API}/v1/wods/${WOD}/pdf`, () => HttpResponse.json({ artifactId: uuid(5), status: 'ready', fileName: 'WOD_Teste.pdf', pages: 1, bytes: 10, generatedAt: '2027-03-01T10:00:00.000Z', failureCode: null, problems: [] })),
    );
    render(detailScreen());
    expect(await screen.findByRole('heading', { name: 'Fran de teste' })).toBeTruthy();
    expect(screen.getByText('21-15-9 · For Time')).toBeTruthy();
    expect(screen.getByText('Tempo limite: 10 min')).toBeTruthy();
    expect(screen.getByText('Em trio')).toBeTruthy();
    expect(screen.getByText('7 por atleta')).toBeTruthy();
    expect(screen.getAllByText('Rx: 43 kg')).toHaveLength(1);
    expect(screen.getAllByText('Escalado: 20 kg')).toHaveLength(2);
    expect(await screen.findByText(`1º ${t.boardMe}: 5:00`)).toBeTruthy();
    expect(screen.getByText(t.boardOptIn)).toBeTruthy();

    // Nenhum tipo escolhido: nenhum campo de valor. Cada tipo mostra só os dele.
    expect(screen.queryByLabelText(t.loadKg)).toBeNull();
    press(radio(t.kinds.load));
    expect(screen.getByLabelText(t.loadKg)).toBeTruthy();
    expect(screen.queryByLabelText(t.rounds)).toBeNull();
    press(radio(t.kinds.rounds_reps));
    expect(screen.getByLabelText(t.rounds)).toBeTruthy();
    expect(screen.getByLabelText(t.extraReps)).toBeTruthy();
    expect(screen.queryByLabelText(t.loadKg)).toBeNull();
    expect(screen.queryByLabelText(t.time)).toBeNull();

    // Valor inválido: recusado no campo, o resto fica.
    type(t.rounds, '1000');
    type(t.extraReps, '4');
    press(button(t.save));
    expect(await screen.findByText(t.fields.rounds)).toBeTruthy();
    expect(screen.getByText(t.fields.scale)).toBeTruthy();
    expect((screen.getByLabelText(t.extraReps) as HTMLInputElement).value).toBe('4');
    expect(await store.outbox.count()).toBe(0);

    press(radio(t.scales.scaled));
    type(t.rounds, '7');
    press(button(t.save));
    expect(await screen.findByText(t.saved)).toBeTruthy();
    const [row] = await store.getRows<WodResultData>(WOD_RESULT);
    expect(row).toMatchObject({ rev: 1, data: { wodId: WOD, scale: 'scaled', resultKind: 'rounds_reps', rounds: 7, extraReps: 4, timeMs: null, loadKg: null } });
    expect(await screen.findByText('Escalado · 7 rodadas + 4 repetições')).toBeTruthy();
    expect(isOff(screen.getByRole('button', { name: t.pdf }))).toBe(false);
    expectTouchTargets();
  });

  it('PDF que não está pronto: o botão fica desligado com o motivo', async () => {
    server.use(http.get(API + PATH, () => HttpResponse.json({ items: [wod({ pdf: { status: 'failed' } })] })));
    render(detailScreen());
    const pdf = await screen.findByRole('button', { name: `${t.pdf}. ${messages.training.pdf.notReady}` });
    expect(isOff(pdf)).toBe(true);
  });

  it('sem internet: o quadro diz que precisa de internet e o PDF fica desligado com o motivo', async () => {
    await store.transaction(async () => {
      await store.put(PACK_KEYS.pack, JSON.stringify({ ...packWith(), wods: [wod()] }));
      await store.put(SYNC_KEYS.owner, A);
    });
    server.use(
      http.get(API + PATH, () => HttpResponse.error()),
      http.get(`${API}/v1/athletes/me/offline-pack`, () => HttpResponse.error()),
      http.get(`${API}/v1/wods/${WOD}/board`, () => HttpResponse.error()),
    );
    render(detailScreen());
    expect(await screen.findByText(t.boardOffline)).toBeTruthy();
    expect(isOff(screen.getByRole('button', { name: `${t.pdf}. ${t.pdfOffline}` }))).toBe(true);
  });

  it('critério 18b na tela: aviso, valor local e do servidor, e "Usar o meu" troca a linha pela edição do id do servidor', async () => {
    const serverResult = { id: uuid(60), rev: 4, ...timeResult(600_000), performedAt: '2027-03-01T10:30:00.000Z' };
    const localId = uuid(61);
    await store.transaction(async () => {
      await store.put(SYNC_KEYS.owner, A);
      await store.putRow(WOD_RESULT, localId, 1, { wodId: WOD, ...timeResult(540_000), performedAt: '2027-03-01T10:40:00.000Z' });
      const seq = await store.outbox.push({ entity: WOD_RESULT, id: localId, rev: 1, payload: '{}' });
      await markDeadNote(store, { seq, entity: WOD_RESULT, id: localId }, 'DUPLICATE_RESULT', NOW);
    });
    server.use(http.get(API + PATH, () => HttpResponse.json({ items: [wod({ myResult: serverResult })] })));
    render(detailScreen());
    const alert = await screen.findByText(t.duplicate);
    expect(alert).toBeTruthy();
    expect(screen.getByText(t.duplicateLocal('Rx · 9:00'))).toBeTruthy();
    expect(screen.getByText(t.duplicateServer('Rx · 10:00'))).toBeTruthy();
    expect(button(t.keepServer)).toBeTruthy();
    press(button(t.useMine));
    await waitFor(async () => expect((await store.getRows(WOD_RESULT)).map(({ id, rev }) => [id, rev])).toEqual([[serverResult.id, 5]]));
    expect((await store.outbox.peek(ALL)).map(({ id, rev }) => [id, rev])).toEqual([[serverResult.id, 5]]);
    expect(await listDead(store)).toEqual([]);
    expect(await screen.findByText('Rx · 9:00')).toBeTruthy();
  });
});

import { act, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '@/api/client';
import { MemoryStore } from '@/core/db/memory-store';
import { messages } from '@/core/i18n/messages.pt-BR';
import { ALL, listDead, markDeadNote, SYNC_KEYS } from '@/core/sync/outbox';
import { CONSENT_LOCAL_DATA, refreshPack } from '@/core/sync/pack';
import { SyncProvider } from '@/core/sync/sync-provider';
import { packWith, savePack, sessionWithSets, setup, STORES, uuid } from '@/core/sync/testing/harness';
import type { OfflinePack, PackAnswer, PackApi } from '@/core/sync/types';
import { API, expectTouchTargets, refused } from '@/test/screen';
import { server } from '@/test/setup';
import { buildChart } from './chart-geometry';
import { EvolutionScreen, formatDelta, HistoryScreen } from './evolution-screens';
import { MeasurementFormScreen } from './measurement-form';
import { formOf, parseDecimal, parseMeasurementForm, type MeasurementForm } from './measurement-parse';
import { createMeasurementRecorder } from './measurement-recorder';
import {
  fetchServerMeasurements, idTime, measurementAttention, mergeServerMeasurements, readMeasurements, type MeasurementData,
} from './measurement-store';
import { diffAgainst, seriesFor, summarize, type MeasurementDto } from './series';

// No navegador, o `react-native-svg` usa os arquivos `.web` (o Metro os escolhe). O teste troca os elementos por SVG simples.
vi.mock('react-native-svg', () => {
  const el = (tag: string) => Object.assign(
    ({ children, d, cx, cy }: { children?: ReactNode; d?: string; cx?: number; cy?: number }) => createElement(tag, { 'data-d': d, 'data-cx': cx, 'data-cy': cy }, children),
    { displayName: tag },
  );
  return { default: el('svg'), Svg: el('svg'), Path: el('path'), Circle: el('circle') };
});

// O formulário do React Native na web leva perto de 1 s para redesenhar com a suíte toda rodando (L-124).
configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 20_000 });

const t = messages.measurements;
type Diary = OfflinePack['consents']['health_diary'];
const diaryPack = (health_diary: Diary): OfflinePack => {
  const base = packWith();
  return { ...base, consents: { ...base.consents, health_diary } };
};
const packApi = (answers: PackAnswer[]): PackApi => ({ getPack: async () => answers.shift() ?? { status: 'network' } });
const packOf = (pack: OfflinePack, etag = `"${pack.consents.health_diary}"`): PackApi => packApi([{ status: 200, etag, pack }]);

const data = (change: Partial<MeasurementData> = {}): MeasurementData => ({
  measuredOn: '2027-01-08', weightKg: 78.9, waistCm: null, hipCm: null, chestCm: null, armCm: null, thighCm: null, ...change,
});
const dto = (n: number, createdAt: string, change: Partial<MeasurementData>, rev = 1): MeasurementDto => ({ ...data(change), id: uuid(n), rev, createdAt });

/** Vetor fixo da história: peso em 01/01 com duas linhas (80,0 às 10h e 79,6 às 11h), 08/01 = 78,9, 15/01 = 78,1; cintura e coxa. */
const VECTOR: MeasurementDto[] = [
  dto(1, '2027-01-01T10:00:00.000Z', { measuredOn: '2027-01-01', weightKg: 80 }),
  dto(2, '2027-01-01T11:00:00.000Z', { measuredOn: '2027-01-01', weightKg: 79.6 }),
  dto(3, '2027-01-08T10:00:00.000Z', { measuredOn: '2027-01-08', weightKg: 78.9, waistCm: 82 }),
  dto(4, '2027-01-15T10:00:00.000Z', { measuredOn: '2027-01-15', weightKg: 78.1, waistCm: 81, thighCm: 55 }),
];

describe('critério 13: série, diferença e gráfico (mesmo vetor da web)', () => {
  it('peso [79,6, 78,9, 78,1]; diferença -1,5 desde o primeiro e -0,8 desde o último; cintura -1,0; coxa sem resumo', () => {
    const weight = seriesFor(VECTOR, 'weightKg');
    expect(weight).toEqual([{ date: '2027-01-01', value: 79.6 }, { date: '2027-01-08', value: 78.9 }, { date: '2027-01-15', value: 78.1 }]);
    expect(summarize(weight)).toMatchObject({ deltaFromFirst: -1.5, deltaFromPrevious: -0.8, first: { value: 79.6 }, previous: { value: 78.9 }, last: { value: 78.1 } });
    const waist = seriesFor(VECTOR, 'waistCm');
    expect(waist).toHaveLength(2);
    expect(summarize(waist)?.deltaFromFirst).toBe(-1);
    expect(summarize(seriesFor(VECTOR, 'thighCm'))).toBeNull();
    expect(summarize([])).toBeNull();
    // A ordem das linhas na entrada não muda o resultado.
    expect(seriesFor([...VECTOR].reverse(), 'weightKg')).toEqual(weight);
  });

  it('diffAgainst: 77,5 digitado dá -2,1 contra 79,6 e -0,6 contra 78,1; lista vazia dá null', () => {
    const weight = seriesFor(VECTOR, 'weightKg');
    expect(diffAgainst(weight, 77.5)).toEqual({ fromFirst: -2.1, fromLast: -0.6 });
    expect(diffAgainst([], 77.5)).toBeNull();
  });

  it('buildChart: x de 24, 160 e 296; y entre 24 e 136; valor menor fica mais baixo; amplitude zero centraliza', () => {
    const { path, dots } = buildChart(seriesFor(VECTOR, 'weightKg'));
    expect(dots.map(({ x }) => x)).toEqual([24, 160, 296]);
    for (const { y } of dots) {
      expect(y).toBeGreaterThanOrEqual(24);
      expect(y).toBeLessThanOrEqual(136);
    }
    expect(dots[2]!.y).toBeGreaterThan(dots[0]!.y);
    expect(dots.map(({ label }) => label)).toEqual(['01/01/2027', '08/01/2027', '15/01/2027']);
    expect(path).toBe(dots.map(({ x, y }, i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' '));
    const flat = buildChart([{ date: '2027-01-01', value: 80 }, { date: '2027-01-05', value: 80 }]);
    expect(flat.dots.map(({ y }) => y)).toEqual([80, 80]);
    expect(buildChart([])).toEqual({ path: '', dots: [] });
  });

  it('diferença com sinal, vírgula e unidade', () => {
    expect(formatDelta(1.2, 'weightKg')).toBe('+1,2 kg');
    expect(formatDelta(-0.4, 'weightKg')).toBe('-0,4 kg');
    expect(formatDelta(-0, 'waistCm')).toBe('0,0 cm');
  });
});

describe('critério 14: formulário', () => {
  const TODAY = '2027-01-20';
  const form = (change: Partial<MeasurementForm> = {}): MeasurementForm => ({ ...formOf(null, TODAY), weightKg: '80', ...change });

  it('82,5 e 82.5 valem 82,5; vírgula e ponto; texto vira "Use só números."', () => {
    expect(parseDecimal('82,5')).toBe(82.5);
    expect(parseDecimal('82.5')).toBe(82.5);
    expect(parseDecimal('8a')).toBeNull();
    expect(parseMeasurementForm(form({ weightKg: '82,5', waistCm: '82.5' }), TODAY)).toEqual({
      ok: true, data: { measuredOn: TODAY, weightKg: 82.5, waistCm: 82.5, hipCm: null, chestCm: null, armCm: null, thighCm: null },
    });
    expect(parseMeasurementForm(form({ weightKg: 'oitenta' }), TODAY)).toEqual({ ok: false, errors: { weightKg: 'number' } });
  });

  it('faixas: peso 19,9 e 400,1 e circunferência 9,9 e 300,1 recusados; 20,0, 400,0, 10,0 e 300,0 passam', () => {
    for (const weightKg of ['19,9', '400,1']) expect(parseMeasurementForm(form({ weightKg }), TODAY)).toEqual({ ok: false, errors: { weightKg: 'weight' } });
    for (const waistCm of ['9,9', '300,1']) expect(parseMeasurementForm(form({ waistCm }), TODAY)).toEqual({ ok: false, errors: { waistCm: 'cm' } });
    const ok = parseMeasurementForm(form({ weightKg: '20,0', waistCm: '10,0', hipCm: '300,0' }), TODAY);
    expect(ok).toMatchObject({ ok: true, data: { weightKg: 20, waistCm: 10, hipCm: 300 } });
    expect(parseMeasurementForm(form({ weightKg: '400' }), TODAY)).toMatchObject({ ok: true, data: { weightKg: 400 } });
    expect(parseMeasurementForm(form({ weightKg: '80,04' }), TODAY)).toMatchObject({ ok: true, data: { weightKg: 80 } });
  });

  it('peso obrigatório; data de hoje por padrão; futuro, antes de 2000 e data inexistente recusados', () => {
    expect(formOf(null, TODAY).date).toBe('20/01/2027');
    expect(parseMeasurementForm(form({ weightKg: ' ' }), TODAY)).toEqual({ ok: false, errors: { weightKg: 'weightRequired' } });
    expect(parseMeasurementForm(form({ date: '21/01/2027' }), TODAY)).toEqual({ ok: false, errors: { date: 'future' } });
    expect(parseMeasurementForm(form({ date: '31/12/1999' }), TODAY)).toEqual({ ok: false, errors: { date: 'tooOld' } });
    expect(parseMeasurementForm(form({ date: '30/02/2027' }), TODAY)).toEqual({ ok: false, errors: { date: 'date' } });
    expect(parseMeasurementForm(form({ date: '01/01/2000' }), TODAY)).toMatchObject({ ok: true, data: { measuredOn: '2000-01-01' } });
  });
});

describe.each(STORES)('medidas no aparelho (%s)', (_, makeStore) => {
  async function start(diary: Diary = 'granted') {
    const h = await setup(makeStore);
    await savePack(h.store, diaryPack(diary));
    let pack: OfflinePack | null = diaryPack(diary);
    let n = 0;
    const recorder = createMeasurementRecorder({ engine: h.engine, pack: () => pack, newId: () => uuid(8000 + ++n) });
    return { ...h, recorder, setPack: (next: OfflinePack) => void (pack = next) };
  }
  const measurementOps = async (store: Awaited<ReturnType<typeof start>>['store']) =>
    (await store.outbox.peek(ALL)).filter(({ entity }) => entity === 'measurement');

  it('critério 14: sem (f) concedida no texto vigente, nada vai para o banco local nem para a fila', async () => {
    for (const diary of ['none', 'declined', 'revoked', 'stale'] as const) {
      const { store, recorder } = await start(diary);
      expect(await recorder.save(null, data())).toEqual({ stored: false, reason: 'consent' });
      expect(await readMeasurements(store)).toEqual([]);
      expect(await store.outbox.count()).toBe(0);
    }
  });

  it('critério 14: salvar sem internet deixa 1 operação com rev 1; com a rede de volta ela vai uma vez e a fila zera', async () => {
    const { store, recorder, engine, server: api } = await start();
    expect(await recorder.save(null, data())).toEqual({ stored: true, id: uuid(8001) });
    expect((await store.outbox.peek(ALL)).map(({ entity, rev }) => [entity, rev])).toEqual([['measurement', 1]]);
    api.script.push({ status: 'network' });
    expect((await engine.flush()).reason).toBe('offline');
    expect(await store.outbox.count()).toBe(1);
    await engine.flush({ force: true });
    expect(await store.outbox.count()).toBe(0);
    expect(api.live('measurement')).toEqual([expect.objectContaining({ id: uuid(8001), rev: 1, data: data() })]);
  });

  it('critério 14: editar usa o mesmo id e rev + 1; apagar manda deleted com a rev seguinte', async () => {
    const { store, recorder, engine, server: api } = await start();
    await recorder.save(null, data());
    await engine.flush();
    await recorder.save(uuid(8001), data({ weightKg: 77.7 }));
    expect((await store.outbox.peek(ALL)).map(({ id, rev }) => [id, rev])).toEqual([[uuid(8001), 2]]);
    await engine.flush();
    expect(api.live('measurement')).toEqual([expect.objectContaining({ rev: 2, data: data({ weightKg: 77.7 }) })]);
    const [row] = await readMeasurements(store);
    await recorder.remove(row!);
    const [op] = await store.outbox.peek(ALL);
    expect([op?.rev, JSON.parse(op!.payload)]).toEqual([3, { deleted: true, data: data({ weightKg: 77.7 }) }]);
    await engine.flush();
    expect(api.live('measurement')).toEqual([]);
    expect(await readMeasurements(store)).toEqual([]);
  });

  it('critério 17: revoked apaga as 3 linhas, a operação e a nota "dead" de medida; stale, declined e none não apagam (L-49, L-55)', async () => {
    const { store, engine } = await start();
    await sessionWithSets(engine, uuid(100), 1);
    await engine.flush();
    await store.transaction(async () => {
      await store.putRow('measurement', uuid(1), 1, data({ measuredOn: '2027-01-01' })); // já enviada
      await store.putRow('measurement', uuid(2), 1, data({ measuredOn: '2027-01-02' }));
      await store.outbox.push({ entity: 'measurement', id: uuid(2), rev: 1, payload: JSON.stringify({ deleted: false, data: data({ measuredOn: '2027-01-02' }) }) });
      await store.putRow('measurement', uuid(3), 1, data({ measuredOn: '2027-01-03' }));
      const seq = await store.outbox.push({ entity: 'measurement', id: uuid(3), rev: 1, payload: JSON.stringify({ deleted: false, data: data({ measuredOn: '2027-01-03' }) }) });
      await markDeadNote(store, { seq, entity: 'measurement', id: uuid(3) }, 'VALIDATION', 0);
    });
    for (const diary of ['stale', 'declined', 'none', 'granted'] as const) {
      await refreshPack(packOf(diaryPack(diary)), store);
      expect(await readMeasurements(store)).toHaveLength(3);
      expect(await measurementOps(store)).toHaveLength(1);
      expect(await listDead(store)).toHaveLength(1);
    }
    await refreshPack(packOf(diaryPack('revoked')), store);
    expect(await readMeasurements(store)).toEqual([]);
    expect(await store.outbox.peek(ALL)).toEqual([]);
    expect(await listDead(store)).toEqual([]);
    expect(await store.get(SYNC_KEYS.deadIndex)).toBeNull();
    expect(await store.getRows('session')).toHaveLength(1);
    expect(await store.getRows('set')).toHaveLength(1);
  });

  it('critério 6b: medida escrita sem internet sobrevive ao texto novo; fica retida sem tentativa e vai depois do novo aceite', async () => {
    const { store, recorder, engine, server: api, setPack } = await start();
    await recorder.save(null, data());
    await refreshPack(packOf(diaryPack('stale')), store); // o texto muda antes de a rede voltar
    setPack(diaryPack('stale'));
    expect(await recorder.save(null, data({ weightKg: 70 }))).toEqual({ stored: false, reason: 'consent' });
    await engine.flush({ force: true });
    expect(api.opsWith(uuid(8001))).toBe(0);
    expect((await store.outbox.peek(ALL)).map(({ id, attempts }) => [id, attempts])).toEqual([[uuid(8001), 0]]);
    expect(await readMeasurements(store)).toHaveLength(1);
    expect((await measurementAttention(store, diaryPack('stale'))).consentHeld).toBe(1);
    await refreshPack(packOf(diaryPack('granted'), '"g2"'), store);
    await engine.flush({ force: true });
    expect(api.opsWith(uuid(8001))).toBe(1);
    expect(api.live('measurement')).toHaveLength(1);
    expect(await store.outbox.count()).toBe(0);
  });

  it('recusa CONSENT_REQUIRED do servidor: o item fica retido, a tela avisa e o pacote é lido de novo', async () => {
    const { store, recorder, engine, server: api, refreshPack: refresh } = await start();
    await recorder.save(null, data());
    api.reject.set(uuid(8001), 'CONSENT_REQUIRED');
    await engine.flush();
    expect(await store.outbox.count()).toBe(1);
    expect(refresh).toHaveBeenCalledOnce();
    expect((await measurementAttention(store, diaryPack('granted'))).consentHeld).toBe(1);
  });

  it('recusa VALIDATION vai para "precisa de atenção" e a linha local fica', async () => {
    const { store, recorder, engine, server: api } = await start();
    await recorder.save(null, data());
    api.reject.set(uuid(8001), 'VALIDATION');
    await engine.flush();
    expect((await measurementAttention(store, diaryPack('granted'))).dead.map(({ reason }) => reason)).toEqual(['VALIDATION']);
    expect(await readMeasurements(store)).toHaveLength(1);
  });

  it('rota 92: troca só a linha sem item na fila e com rev maior; lápide não volta; guarda a hora do servidor', async () => {
    const { store, recorder, engine } = await start();
    await recorder.save(null, data({ weightKg: 70 }));
    await engine.record('measurement', uuid(3), data(), false);
    await engine.record('measurement', uuid(3), data(), true); // apagada no aparelho: lápide com rev 2
    await store.transaction(() => store.putRow('measurement', uuid(2), 2, data({ weightKg: 71 })));
    await store.transaction(async () => {
      for (const { seq } of await store.outbox.peek(ALL)) if (seq !== 1) await store.outbox.ack([seq]);
    });
    const changed = await mergeServerMeasurements(store, [
      dto(8001, '2027-01-08T10:00:00.000Z', { weightKg: 90 }, 5), dto(2, '2027-01-08T10:00:00.000Z', { weightKg: 92 }, 1),
      dto(3, '2027-01-08T10:00:00.000Z', { weightKg: 93 }, 2), dto(4, '2027-01-09T10:00:00.000Z', { weightKg: 94 }, 1),
    ]);
    expect(changed).toBe(1);
    const rows = Object.fromEntries((await readMeasurements(store)).map((m) => [m.id, [m.weightKg, m.createdAt]]));
    expect(rows).toEqual({ [uuid(8001)]: [70, idTime(uuid(8001))], [uuid(2)]: [71, idTime(uuid(2))], [uuid(4)]: [94, '2027-01-09T10:00:00.000Z'] });
  });
});

it('CONSENT_LOCAL_DATA liga health_diary às entidades meal e measurement', () => {
  expect(CONSENT_LOCAL_DATA.health_diary).toEqual(['meal', 'measurement']);
});

it('idTime lê a hora do UUID v7', () => {
  expect(idTime('0194b0e4-5c00-7000-8000-000000000001')).toBe(new Date(0x0194b0e45c00).toISOString());
});

describe('rota 92 no aparelho', () => {
  const client = () => createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' });
  const page = (from: number, n: number, nextCursor: string | null) => ({
    items: Array.from({ length: n }, (_, i) => dto(from + i, '2027-01-01T10:00:00.000Z', { measuredOn: '2027-01-01' })), nextCursor,
  });

  it('lê todas as páginas com limit 100', async () => {
    const asked: string[] = [];
    server.use(http.get(`${API}/v1/athletes/me/measurements`, ({ request }) => {
      const url = new URL(request.url);
      asked.push(url.search);
      return HttpResponse.json(url.searchParams.get('cursor') === 'c2' ? page(101, 20, null) : page(1, 100, 'c2'));
    }));
    const answer = await fetchServerMeasurements(client());
    expect(answer.ok && answer.items.length).toBe(120);
    expect(asked).toEqual(['?limit=100', '?limit=100&cursor=c2']);
  });

  it('CONSENT_REQUIRED, FORBIDDEN e sem rede', async () => {
    server.use(http.get(`${API}/v1/athletes/me/measurements`, () => refused(403, 'CONSENT_REQUIRED', [{ kinds: ['health_diary'] }])));
    expect(await fetchServerMeasurements(client())).toEqual({ ok: false, reason: 'consent' });
    server.use(http.get(`${API}/v1/athletes/me/measurements`, () => refused(403, 'FORBIDDEN')));
    expect(await fetchServerMeasurements(client())).toEqual({ ok: false, reason: 'forbidden' });
    server.use(http.get(`${API}/v1/athletes/me/measurements`, () => HttpResponse.error()));
    expect(await fetchServerMeasurements(client())).toEqual({ ok: false, reason: 'offline' });
  });
});

describe('telas de evolução (critério 15)', () => {
  const A = 'aluno-a';
  const NOW = Date.parse('2027-01-20T15:00:00.000Z');
  let client: ApiClient;
  let store: MemoryStore;
  let pack: OfflinePack;
  let packOnline: boolean;
  let serverItems: MeasurementDto[];
  const isCurrentUser = (userId: string) => userId === A;
  const provide = (child: ReactElement) => createElement(SyncProvider, { client, store, userId: A, isCurrentUser, now: () => NOW }, child);
  const handlers = { onAdd: vi.fn(), onHistory: vi.fn(), onConsent: vi.fn(), onLater: vi.fn(), onOpenPending: vi.fn(), onEdit: vi.fn() };
  const evolution = (isAthlete = true) => provide(createElement(EvolutionScreen, { client, isAthlete, ...handlers }));
  const history = () => provide(createElement(HistoryScreen, { client, isAthlete: true, ...handlers }));
  const putVector = () => store.transaction(async () => {
    for (const { id, rev, createdAt, ...rest } of VECTOR) await store.putRow('measurement', id, rev, { ...rest, createdAt });
  });
  // No react-native-web, o `Pressable` recebe `disabled` e `onPress` novos num efeito passivo; `settle` deixa o efeito rodar (L-125).
  const settle = () => act(async () => {});

  beforeEach(async () => {
    vi.resetAllMocks();
    client = createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' });
    store = new MemoryStore();
    await store.open(A);
    pack = diaryPack('granted');
    packOnline = true;
    serverItems = [];
    await savePack(store, pack);
    server.use(
      http.get(`${API}/healthz`, () => (packOnline ? HttpResponse.json({ ok: true }) : HttpResponse.error())),
      http.get(`${API}/v1/athletes/me/offline-pack`, () => (packOnline ? HttpResponse.json(pack, { headers: { ETag: '"p1"' } }) : HttpResponse.error())),
      http.get(`${API}/v1/athletes/me/measurements`, () => (packOnline ? HttpResponse.json({ items: serverItems, nextCursor: null }) : HttpResponse.error())),
      http.post(`${API}/v1/sync/batch`, () => HttpResponse.error()),
    );
  });

  it('carregando e depois vazio, com a instrução e o botão de registrar; alvos de 44 e rótulos', async () => {
    render(evolution());
    expect(screen.getByText(messages.state.loading)).toBeTruthy();
    expect(await screen.findByText(t.emptyChart)).toBeTruthy();
    expect(screen.getByRole('button', { name: t.add })).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expectTouchTargets();
    fireEvent.click(screen.getByRole('button', { name: t.add }));
    expect(handlers.onAdd).toHaveBeenCalledOnce();
  });

  it('gráfico com rótulo, diferença desde o primeiro e desde o último registro, lista de valores; seletor de medida', async () => {
    await putVector();
    render(evolution());
    const chart = await screen.findByRole('img');
    expect(chart.getAttribute('aria-label')).toBe('Gráfico de peso: 3 registros, de 01/01/2027 a 15/01/2027');
    expect(chart.querySelectorAll('circle')).toHaveLength(3);
    expect(screen.getByLabelText('-1,5 kg desde o primeiro registro')).toBeTruthy();
    expect(screen.getByLabelText('-0,8 kg desde o último registro')).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['15/01/2027: 78,1 kg', '08/01/2027: 78,9 kg', '01/01/2027: 79,6 kg']);
    expectTouchTargets();
    fireEvent.click(screen.getByRole('radio', { name: t.metrics.waistCm }));
    expect((await screen.findByRole('img')).getAttribute('aria-label')).toBe('Gráfico de cintura: 2 registros, de 08/01/2027 a 15/01/2027');
    expect(screen.getByLabelText('-1,0 cm desde o primeiro registro')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: t.metrics.thighCm }));
    expect(await screen.findByText(t.emptyChart)).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['15/01/2027: 55,0 cm']);
    fireEvent.click(screen.getByRole('link', { name: t.history }));
    expect(handlers.onHistory).toHaveBeenCalledOnce();
  });

  it('aparelho novo: com internet lê a rota 92 e mostra o gráfico', async () => {
    serverItems = VECTOR;
    render(evolution());
    expect((await screen.findByRole('img')).getAttribute('aria-label')).toBe('Gráfico de peso: 3 registros, de 01/01/2027 a 15/01/2027');
    expect(await readMeasurements(store)).toHaveLength(4);
  });

  it('erro de leitura do aparelho, com nova tentativa', async () => {
    const getRows = vi.spyOn(store, 'getRows').mockRejectedValue(new Error('banco fechado'));
    render(evolution());
    expect((await screen.findByRole('alert')).textContent).toContain(messages.state.error);
    getRows.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: messages.state.retry }));
    expect(await screen.findByText(t.emptyChart)).toBeTruthy();
  });

  it('sem internet: as medidas do aparelho continuam e o aviso aparece', async () => {
    await putVector();
    packOnline = false;
    render(evolution());
    expect(await screen.findByText(t.offline)).toBeTruthy();
    expect(screen.getByRole('img')).toBeTruthy();
  });

  it('sem permissão: conta que não é de aluno, ou a rota 92 responde FORBIDDEN', async () => {
    const view = render(evolution(false));
    expect((await screen.findByRole('alert')).textContent).toContain(messages.state.forbidden);
    view.unmount();
    server.use(http.get(`${API}/v1/athletes/me/measurements`, () => refused(403, 'FORBIDDEN')));
    render(evolution());
    expect((await screen.findByRole('alert')).textContent).toContain(messages.state.forbidden);
  });

  it('autorização ausente pede (f) com "Ativar" e "Agora não"; revogada ou com texto novo mostra "Autorização desativada" e esconde as medidas', async () => {
    await putVector();
    for (const diary of ['none', 'declined', 'revoked', 'stale'] as const) {
      pack = diaryPack(diary);
      await savePack(store, pack);
      const view = render(evolution());
      expect(await screen.findByText(diary === 'revoked' || diary === 'stale' ? t.consentOff : t.consentTitle)).toBeTruthy();
      expect(screen.queryByRole('img')).toBeNull();
      expect(screen.queryByText(/78,1/)).toBeNull();
      expectTouchTargets();
      fireEvent.click(screen.getByRole('button', { name: t.consentGo }));
      fireEvent.click(screen.getByRole('button', { name: t.consentLater }));
      view.unmount();
    }
    expect(handlers.onConsent).toHaveBeenCalledTimes(4);
    expect(handlers.onLater).toHaveBeenCalledTimes(4);
  });

  it('CONSENT_REQUIRED em "precisa de atenção": "Ative a autorização do diário de saúde para guardar medidas." e o contador de pendentes', async () => {
    await store.transaction(async () => {
      await store.putRow('measurement', uuid(1), 1, data());
      const seq = await store.outbox.push({ entity: 'measurement', id: uuid(1), rev: 1, payload: JSON.stringify({ deleted: false, data: data() }) });
      await markDeadNote(store, { seq, entity: 'measurement', id: uuid(1) }, 'CONSENT_REQUIRED', 0);
      await store.putRow('measurement', uuid(2), 1, data({ measuredOn: '2027-01-09' }));
      await store.outbox.push({ entity: 'measurement', id: uuid(2), rev: 1, payload: JSON.stringify({ deleted: false, data: data({ measuredOn: '2027-01-09' }) }) });
    });
    render(evolution());
    expect(await screen.findByText(t.consentHeld)).toBeTruthy();
    expect((await screen.findByTestId('measurement-pending-count')).textContent).toBe(t.pending(1));
    fireEvent.click(screen.getByRole('link', { name: t.openPending }));
    expect(handlers.onOpenPending).toHaveBeenCalledOnce();
  });

  describe('formulário', () => {
    const form = (onDone = vi.fn()) => provide(createElement(MeasurementFormScreen, { measurement: null, isAthlete: true, onDone, onConsent: handlers.onConsent, now: () => NOW }));
    const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const rows = () => store.getRows<MeasurementData>('measurement');

    it('primeira medida: nenhuma diferença; 19,9 e 400,1 mostram o erro do campo e preservam os demais; 82.5 salva com rev 1', async () => {
      const onDone = vi.fn();
      render(form(onDone));
      await screen.findByLabelText(t.fields.weightKg);
      expect((screen.getByLabelText(t.fields.date) as HTMLInputElement).value).toBe('20/01/2027');
      expectTouchTargets();
      type(t.fields.waistCm, '82,5');
      type(t.fields.weightKg, '19,9');
      expect(screen.queryByTestId('measurement-diff-weightKg')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: t.save }));
      expect(await screen.findByText(t.errors.weight)).toBeTruthy();
      expect((screen.getByLabelText(t.fields.waistCm) as HTMLInputElement).value).toBe('82,5');
      type(t.fields.weightKg, '400,1');
      fireEvent.click(screen.getByRole('button', { name: t.save }));
      expect(await screen.findByText(t.errors.weight)).toBeTruthy();
      type(t.fields.hipCm, 'abc');
      type(t.fields.weightKg, '82.5');
      fireEvent.click(screen.getByRole('button', { name: t.save }));
      expect(await screen.findByText(t.errors.number)).toBeTruthy();
      expect(screen.queryByText(t.errors.weight)).toBeNull();
      type(t.fields.hipCm, '');
      await settle();
      fireEvent.click(screen.getByRole('button', { name: t.save }));
      await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
      expect(await rows()).toEqual([{ id: expect.any(String), rev: 1, data: { measuredOn: '2027-01-20', weightKg: 82.5, waistCm: 82.5, hipCm: null, chestCm: null, armCm: null, thighCm: null } }]);
      expect((await store.outbox.peek(ALL)).map(({ entity, rev }) => [entity, rev])).toEqual([['measurement', 1]]);
    });

    it('diferença na hora: 77,5 kg dá "-2,1 kg desde o primeiro registro e -0,6 kg desde o último"', async () => {
      await putVector();
      render(form());
      await screen.findByLabelText(t.fields.weightKg);
      type(t.fields.weightKg, '77,5');
      expect((await screen.findByTestId('measurement-diff-weightKg')).textContent).toBe('-2,1 kg desde o primeiro registro e -0,6 kg desde o último');
      type(t.fields.weightKg, '19');
      await waitFor(() => expect(screen.queryByTestId('measurement-diff-weightKg')).toBeNull());
      type(t.fields.thighCm, '56');
      expect((await screen.findByTestId('measurement-diff-thighCm')).textContent).toBe('+1,0 cm desde o primeiro registro e +1,0 cm desde o último');
    });

    it('sem (f) mostra o pedido e não grava nada', async () => {
      pack = diaryPack('stale');
      await savePack(store, pack);
      render(form());
      expect(await screen.findByText(t.consentOff)).toBeTruthy();
      expect(screen.queryByLabelText(t.fields.weightKg)).toBeNull();
      expect(await rows()).toEqual([]);
      expect(await store.outbox.count()).toBe(0);
    });
  });

  describe('histórico', () => {
    it('vazio com o botão de registrar', async () => {
      render(history());
      expect(await screen.findByText(t.emptyHistory)).toBeTruthy();
      expectTouchTargets();
    });

    it('lista por data; editar abre o formulário; apagar pede confirmação e manda deleted com rev + 1', async () => {
      await putVector();
      render(history());
      const edit = await screen.findByRole('button', { name: t.editLabel('15/01/2027', '78,1 kg') });
      expect(screen.getAllByRole('heading').map((h) => h.textContent).slice(1)).toEqual(['15/01/2027', '08/01/2027', '01/01/2027', '01/01/2027']);
      expectTouchTargets();
      fireEvent.click(edit);
      expect(handlers.onEdit).toHaveBeenCalledWith(uuid(4));
      fireEvent.click(screen.getByRole('button', { name: t.removeLabel('15/01/2027', '78,1 kg') }));
      expect(await screen.findByText(t.removeQuestion('15/01/2027'))).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: t.keep }));
      expect(await store.outbox.count()).toBe(0);
      fireEvent.click(await screen.findByRole('button', { name: t.removeLabel('15/01/2027', '78,1 kg') }));
      await settle();
      fireEvent.click(await screen.findByRole('button', { name: t.removeConfirm }));
      await waitFor(async () => expect(await store.outbox.count()).toBe(1));
      const [op] = await store.outbox.peek(ALL);
      expect([op?.id, op?.rev, JSON.parse(op!.payload).deleted]).toEqual([uuid(4), 2, true]);
      await waitFor(() => expect(screen.queryByRole('button', { name: t.editLabel('15/01/2027', '78,1 kg') })).toBeNull());
    });
  });
});

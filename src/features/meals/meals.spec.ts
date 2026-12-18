import { act, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '@/api/client';
import { MemoryStore } from '@/core/db/memory-store';
import { messages } from '@/core/i18n/messages.pt-BR';
import { ExpoPhotoProcessor } from '@/core/media/expo-photo-processor';
import { assertProcessed, fitInside, MAX_PHOTO_BYTES, preparePhoto, PhotoTooLargeError } from '@/core/media/photo-processor';
import type { PhotoProcessor, PhotoSource, ProcessedPhoto } from '@/core/media/photo-source';
import type { PhotoApi, UploadAnswer } from '@/core/media/photo-upload';
import { ALL, listDead, markDeadNote, SYNC_KEYS } from '@/core/sync/outbox';
import { CONSENT_LOCAL_DATA, refreshPack } from '@/core/sync/pack';
import { SyncProvider } from '@/core/sync/sync-provider';
import { packWith, savePack, sessionWithSets, setup, STORES, uuid } from '@/core/sync/testing/harness';
import type { OfflinePack, PackAnswer, PackApi } from '@/core/sync/types';
import { API, expectTouchTargets } from '@/test/screen';
import { server } from '@/test/setup';
import { DaySummary, MealsDay } from './day-summary';
import { MealFormScreen } from './meal-form';
import { createMealRecorder, parseMealForm, type MealForm } from './meal-recorder';
import { dayOf, mealAttention, mealsOfDay, mergeServerMeals, readMeals, totalsOf, zonedToIso, type MealData, type MealDto, type StoredMeal } from './meal-store';

const media = vi.hoisted(() => ({ resize: [] as unknown[], save: [] as unknown[], out: { width: 1600, height: 1200 } }));
vi.mock('expo-file-system', () => ({ File: class { size = 1234; }, Paths: {} }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
  ImageManipulator: {
    manipulate: () => {
      const context = {
        resize(size: unknown) { media.resize.push(size); return context; },
        renderAsync: async () => ({
          saveAsync: async (options: unknown) => (media.save.push(options), { uri: 'file:///reduzida.jpg', ...media.out }),
          release: () => undefined,
        }),
        release: () => undefined,
      };
      return context;
    },
  },
}));

// O formulário inteiro do React Native na web leva perto de 1 s para redesenhar com a suíte toda rodando; 1 s de espera dava falha ao acaso.
configure({ asyncUtilTimeout: 5_000 });
// A espera de 5 s precisa caber no tempo do teste; na máquina lenta do GitHub, 5 s por teste não bastavam.
vi.setConfig({ testTimeout: 20_000 });

const t = messages.meals;
const TZ = 'America/Sao_Paulo';
type Diary = OfflinePack['consents']['health_diary'];
const diaryPack = (health_diary: Diary): OfflinePack => {
  const base = packWith();
  return { ...base, consents: { ...base.consents, health_diary } };
};
const meal = (n: number, change: Partial<MealData> = {}): MealData => ({
  eatenAt: '2027-03-01T15:00:00.000Z', kind: 'lunch', description: `refeicao-sentinela-${n}`, kcal: 500, proteinG: 30, carbsG: 50.5, fatG: 10, photoId: null, ...change,
});
const packApi = (answers: PackAnswer[]): PackApi => ({ getPack: async () => answers.shift() ?? { status: 'network' } });
const packOf = (pack: OfflinePack, etag = `"${pack.consents.health_diary}"`): PackApi => packApi([{ status: 200, etag, pack }]);

describe.each(STORES)('refeições no aparelho (%s)', (_, makeStore) => {
  async function start(diary: Diary = 'granted') {
    const h = await setup(makeStore);
    await savePack(h.store, diaryPack(diary));
    let pack: OfflinePack | null = diaryPack(diary);
    let n = 0;
    const recorder = createMealRecorder({ engine: h.engine, pack: () => pack, newId: () => uuid(7000 + ++n) });
    return { ...h, recorder, setPack: (next: OfflinePack) => void (pack = next) };
  }

  it('critério 17: sem (f) concedida no texto vigente, nada vai para o banco local nem para a fila', async () => {
    for (const diary of ['none', 'declined', 'revoked', 'stale'] as const) {
      const { store, recorder } = await start(diary);
      expect(await recorder.save(null, meal(1))).toEqual({ stored: false, reason: 'consent' });
      expect(await readMeals(store)).toEqual([]);
      expect(await store.outbox.count()).toBe(0);
    }
  });

  it('critério 17: com (f), salvar sem internet deixa 1 operação; com a rede de volta ela vai uma vez e a fila zera', async () => {
    const { store, recorder, engine, server: api } = await start();
    const saved = await recorder.save(null, meal(1));
    expect(saved).toEqual({ stored: true, id: uuid(7001) });
    expect((await store.outbox.peek(ALL)).map(({ entity, rev }) => [entity, rev])).toEqual([['meal', 1]]);
    api.script.push({ status: 'network' });
    expect((await engine.flush()).reason).toBe('offline');
    expect(await store.outbox.count()).toBe(1);
    await engine.flush({ force: true });
    expect(await store.outbox.count()).toBe(0);
    expect(api.live('meal')).toEqual([expect.objectContaining({ id: uuid(7001), rev: 1, data: meal(1) })]);
  });

  it('editar usa o mesmo id e rev + 1; apagar manda deleted com a rev seguinte', async () => {
    const { store, recorder, engine, server: api } = await start();
    await recorder.save(null, meal(1));
    await recorder.save(uuid(7001), meal(1, { kcal: 600 }));
    expect((await store.outbox.peek(ALL)).map(({ id, rev }) => [id, rev])).toEqual([[uuid(7001), 2]]);
    await engine.flush();
    const [row] = await readMeals(store);
    await recorder.remove(row!);
    const [op] = await store.outbox.peek(ALL);
    expect([op?.rev, JSON.parse(op!.payload).deleted]).toEqual([3, true]);
    await engine.flush();
    expect(api.live('meal')).toEqual([]);
    expect(await readMeals(store)).toEqual([]);
  });

  it('critério 22: revoked apaga linhas, fila e notas de refeição; stale, declined e none não apagam (L-55)', async () => {
    const { store, engine } = await start();
    await sessionWithSets(engine, uuid(100), 1);
    await engine.flush();
    await store.transaction(async () => {
      await store.putRow('meal', uuid(1), 1, meal(1)); // já enviada
      await store.putRow('meal', uuid(2), 1, meal(2));
      await store.outbox.push({ entity: 'meal', id: uuid(2), rev: 1, payload: JSON.stringify({ deleted: false, data: meal(2) }) });
      await store.putRow('meal', uuid(3), 1, meal(3));
      const seq = await store.outbox.push({ entity: 'meal', id: uuid(3), rev: 1, payload: JSON.stringify({ deleted: false, data: meal(3) }) });
      await markDeadNote(store, { seq, entity: 'meal', id: uuid(3) }, 'VALIDATION', 0);
    });
    for (const diary of ['stale', 'declined', 'none', 'granted'] as const) {
      await refreshPack(packOf(diaryPack(diary)), store);
      expect(await readMeals(store)).toHaveLength(3);
      expect((await store.outbox.peek(ALL)).filter(({ entity }) => entity === 'meal')).toHaveLength(1);
      expect(await listDead(store)).toHaveLength(1);
    }
    await refreshPack(packOf(diaryPack('revoked')), store);
    expect(await readMeals(store)).toEqual([]);
    expect(await store.outbox.peek(ALL)).toEqual([]);
    expect(await listDead(store)).toEqual([]);
    expect(await store.get(SYNC_KEYS.deadIndex)).toBeNull();
    expect(await store.getRows('session')).toHaveLength(1);
    expect(await store.getRows('set')).toHaveLength(1);
  });

  it('critério 19: refeição escrita sem internet sobrevive ao texto novo; fica retida sem tentativa e vai depois do novo aceite', async () => {
    const { store, recorder, engine, server: api, setPack } = await start();
    await recorder.save(null, meal(1));
    // O texto muda antes de a rede voltar.
    await refreshPack(packOf(diaryPack('stale')), store);
    setPack(diaryPack('stale'));
    expect(await recorder.save(null, meal(2))).toEqual({ stored: false, reason: 'consent' });
    await engine.flush({ force: true });
    expect(api.opsWith(uuid(7001))).toBe(0);
    expect((await store.outbox.peek(ALL)).map(({ id, attempts }) => [id, attempts])).toEqual([[uuid(7001), 0]]);
    expect(await readMeals(store)).toHaveLength(1);
    expect((await mealAttention(store, diaryPack('stale'))).consentHeld).toBe(1);
    await refreshPack(packOf(diaryPack('granted'), '"g2"'), store);
    await engine.flush({ force: true });
    expect(api.opsWith(uuid(7001))).toBe(1);
    expect(api.live('meal')).toHaveLength(1);
    expect(await store.outbox.count()).toBe(0);
  });

  it('recusa CONSENT_REQUIRED do servidor: o item fica retido, a tela avisa e o pacote é lido de novo', async () => {
    const { store, recorder, engine, server: api, refreshPack: refresh } = await start();
    await recorder.save(null, meal(1));
    api.reject.set(uuid(7001), 'CONSENT_REQUIRED');
    await engine.flush();
    expect(await store.outbox.count()).toBe(1);
    expect(refresh).toHaveBeenCalledOnce();
    expect((await mealAttention(store, diaryPack('granted'))).consentHeld).toBe(1);
  });

  it('critério 19: recusa do servidor com o pacote "g1"; texto novo e novo aceite trazem de volta o mesmo pacote "g1": o item segue (ETag igual não prende)', async () => {
    const { store, recorder, engine, server: api } = await start();
    await refreshPack(packOf(diaryPack('granted'), '"g1"'), store);
    await recorder.save(null, meal(1));
    api.reject.set(uuid(7001), 'CONSENT_REQUIRED');
    await engine.flush({ force: true });
    expect(await store.outbox.count()).toBe(1);
    await refreshPack(packOf(diaryPack('stale'), '"s1"'), store);
    await engine.flush({ force: true });
    expect(api.opsWith(uuid(7001))).toBe(1); // retido pelo pacote: não sai
    api.reject.delete(uuid(7001));
    // O conteúdo do pacote depois do novo aceite é igual ao de antes: o ETag (SHA-256 do conteúdo) volta a ser "g1".
    await refreshPack(packOf(diaryPack('granted'), '"g1"'), store);
    await engine.flush({ force: true });
    expect(api.opsWith(uuid(7001))).toBe(2);
    expect(await store.outbox.count()).toBe(0);
    expect(api.live('meal')).toHaveLength(1);
  });

  it('critério 21g: photoDropped vira aviso "A foto não pôde ser anexada" na refeição', async () => {
    const { store, recorder, engine, server: api } = await start();
    await recorder.save(null, meal(1, { photoId: uuid(55) }));
    api.tamper = (results) => results.map((r) => (r.result === 'applied' ? { ...r, photoDropped: true } : r));
    await engine.flush();
    expect([...(await mealAttention(store, diaryPack('granted'))).photoDropped]).toEqual([uuid(7001)]);
  });

  it('rota 84: troca só a linha sem item na fila e com rev maior; lápide não volta', async () => {
    const { store, recorder } = await start();
    await recorder.save(null, meal(1));
    await store.transaction(async () => {
      await store.putRow('meal', uuid(2), 2, meal(2));
      await store.put(SYNC_KEYS.tombstone('meal', uuid(3)), '4');
    });
    const dto = (id: string, rev: number, description: string): MealDto => ({
      ...meal(9, { description }), id, rev, confirmed: false, source: 'manual', analysis: null,
    });
    const changed = await mergeServerMeals(store, [
      dto(uuid(7001), 5, 'servidor-1'), dto(uuid(2), 1, 'servidor-velho'), dto(uuid(3), 3, 'servidor-apagado'), dto(uuid(4), 1, 'servidor-novo'),
    ]);
    expect(changed).toBe(1);
    const rows = Object.fromEntries((await readMeals(store)).map((m) => [m.id, m.description]));
    expect(rows).toEqual({ [uuid(7001)]: 'refeicao-sentinela-1', [uuid(2)]: 'refeicao-sentinela-2', [uuid(4)]: 'servidor-novo' });
  });
});

describe('resumo e formulário', () => {
  it('critério 10 no aparelho: soma só confirmadas, nulo não soma, "sem valor" conta 1; 23h30 do fuso cai no dia certo', () => {
    const meals: StoredMeal[] = [
      meal(1, { kcal: 300, proteinG: 10.1, carbsG: 20, fatG: 5 }), meal(2, { kcal: 200, proteinG: null, carbsG: 10.2, fatG: null }),
      meal(3, { kcal: null, proteinG: 0.1, carbsG: null, fatG: null }), meal(4, { kcal: null, proteinG: null, carbsG: null, fatG: null }),
      { ...meal(5, { kcal: 900 }), confirmed: false },
    ];
    expect(totalsOf(meals)).toEqual({ kcal: 500, proteinG: 10.2, carbsG: 30.2, fatG: 5, confirmedCount: 4, withoutValueCount: 1 });
    expect(totalsOf([])).toEqual({ kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, confirmedCount: 0, withoutValueCount: 0 });
    const late = zonedToIso('2027-03-01', '23:30', TZ);
    expect(late).toBe('2027-03-02T02:30:00.000Z');
    expect(dayOf(late, TZ)).toBe('2027-03-01');
    const rows = [{ ...meal(1, { eatenAt: late }), id: 'a', rev: 1 }, { ...meal(2, { eatenAt: '2027-03-02T12:00:00.000Z' }), id: 'b', rev: 1 }];
    expect(mealsOfDay(rows, '2027-03-01', TZ).map(({ id }) => id)).toEqual(['a']);
  });

  it('valida os campos como a entidade meal: descrição até 500, kcal inteiro de 0 a 10000, gramas até 1000 com uma casa', () => {
    const form: MealForm = { date: '01/03/2027', time: '12:30', kind: 'lunch', description: ' arroz ', kcal: '', protein: '12,5', carbs: '', fat: '0' };
    expect(parseMealForm(form, TZ, null)).toEqual({
      ok: true, data: { eatenAt: '2027-03-01T15:30:00.000Z', kind: 'lunch', description: 'arroz', kcal: null, proteinG: 12.5, carbsG: null, fatG: 0, photoId: null },
    });
    const bad = parseMealForm({ ...form, description: 'x'.repeat(501), kcal: '-1', protein: '1000,5', carbs: '1,25', date: '31/02/2027', time: '24:00', kind: null }, TZ, null);
    expect(bad).toEqual({ ok: false, errors: { date: true, time: true, kind: true, description: true, kcal: true, protein: true, carbs: true } });
    expect(parseMealForm({ ...form, description: '   ' }, TZ, null)).toEqual({ ok: false, errors: { description: true } });
  });
});

describe('critério 17: foto reduzida no aparelho antes do envio', () => {
  beforeEach(() => {
    media.resize.length = 0;
    media.save.length = 0;
    media.out = { width: 1600, height: 1200 };
  });

  it('lado maior até 1600, sem aumentar foto pequena', () => {
    expect(fitInside(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitInside(1000, 3000)).toEqual({ width: 533, height: 1600 });
    expect(fitInside(1600, 900)).toBeNull();
  });

  it('ExpoPhotoProcessor: redimensiona, salva JPEG 0,82 (o arquivo novo não leva EXIF) e mede o arquivo', async () => {
    const processor = new ExpoPhotoProcessor(async () => 4321, async () => undefined);
    expect(await processor.process('file:///original.jpg', 4000, 3000)).toEqual({ uri: 'file:///reduzida.jpg', width: 1600, height: 1200, bytes: 4321 });
    expect(media.resize).toEqual([{ width: 1600, height: 1200 }]);
    expect(media.save).toEqual([{ compress: 0.82, format: 'jpeg', base64: false }]);
    media.out = { width: 800, height: 600 };
    await processor.process('file:///pequena.jpg', 800, 600);
    expect(media.resize).toHaveLength(1);
  });

  it('acima de 10 MB: "A imagem é grande demais. O limite é 10 MB."; resultado não reduzido não sai', async () => {
    const removed: string[] = [];
    const remove = async (uri: string) => void removed.push(uri);
    await expect(new ExpoPhotoProcessor(async () => MAX_PHOTO_BYTES + 1, remove).process('file:///x.jpg', 4000, 3000)).rejects.toThrow(t.photoTooLarge);
    // O JPEG gerado grande demais não fica no cache.
    expect(removed).toEqual(['file:///reduzida.jpg']);
    expect(() => assertProcessed({ uri: 'x', width: 1601, height: 10, bytes: 1 })).toThrow('PHOTO_NOT_REDUCED');
    const source: PhotoSource = { pick: async () => ({ uri: 'file:///cache/ImagePicker/copia.jpg', width: 10, height: 10 }) };
    const discarded: string[] = [];
    const big: PhotoProcessor = {
      process: async () => ({ uri: 'file:///cache/ImageManipulator/grande.jpg', width: 10, height: 10, bytes: MAX_PHOTO_BYTES + 1 }),
      discard: async (uri) => void discarded.push(uri),
    };
    await expect(preparePhoto({ source, processor: big }, 'library')).rejects.toBeInstanceOf(PhotoTooLargeError);
    // Falhou: nem o resultado nem a cópia do seletor ficam no cache.
    expect(discarded).toEqual(['file:///cache/ImageManipulator/grande.jpg', 'file:///cache/ImagePicker/copia.jpg']);
    expect(await preparePhoto({ source: { pick: async () => null }, processor: big }, 'camera')).toBeNull();
  });

  it('preparePhoto apaga a cópia do seletor logo depois da redução; o JPEG reduzido fica para o envio', async () => {
    const discarded: string[] = [];
    const source: PhotoSource = { pick: async () => ({ uri: 'file:///cache/ImagePicker/copia.jpg', width: 4000, height: 3000 }) };
    const processor: PhotoProcessor = {
      process: async () => ({ uri: 'file:///cache/ImageManipulator/reduzida.jpg', width: 1600, height: 1200, bytes: 10 }),
      discard: async (uri) => void discarded.push(uri),
    };
    expect(await preparePhoto({ source, processor }, 'camera')).toMatchObject({ uri: 'file:///cache/ImageManipulator/reduzida.jpg' });
    expect(discarded).toEqual(['file:///cache/ImagePicker/copia.jpg']);
  });
});

describe('telas de refeições', () => {
  const A = 'aluno-a';
  const NOW = Date.parse('2027-03-01T15:00:00.000Z');
  let client: ApiClient;
  let store: MemoryStore;
  let pack: OfflinePack;
  let packOnline: boolean;
  const isCurrentUser = (userId: string) => userId === A;
  const provide = (child: ReactElement) => createElement(SyncProvider, { client, store, userId: A, isCurrentUser, now: () => NOW }, child);
  const handlers = { onAdd: vi.fn(), onOpen: vi.fn(), onConsent: vi.fn(), onLater: vi.fn(), onOpenPending: vi.fn() };
  const day = (isAthlete = true) => provide(createElement(MealsDay, { client, isAthlete, now: () => NOW, ...handlers }));

  beforeEach(async () => {
    vi.resetAllMocks();
    client = createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' });
    store = new MemoryStore();
    await store.open(A);
    pack = diaryPack('granted');
    packOnline = true;
    await savePack(store, pack);
    server.use(
      http.get(`${API}/healthz`, () => (packOnline ? HttpResponse.json({ ok: true }) : HttpResponse.error())),
      http.get(`${API}/v1/athletes/me/offline-pack`, () => (packOnline ? HttpResponse.json(pack, { headers: { ETag: '"p1"' } }) : HttpResponse.error())),
      http.get(`${API}/v1/athletes/me/meals`, () => HttpResponse.json({ items: [], nextCursor: null })),
      http.post(`${API}/v1/sync/batch`, () => HttpResponse.error()),
    );
  });

  it('carregando e depois vazio, com resumo zerado', async () => {
    render(day());
    expect(screen.getByText(messages.state.loading)).toBeTruthy();
    expect(await screen.findByText(t.empty)).toBeTruthy();
    expect(screen.getByTestId('meal-day-totals').getAttribute('aria-label')).toBe(t.summary('0', '0', '0', '0'));
    expectTouchTargets();
  });

  it('lista do dia com resumo, "N sem valor" e o aviso de foto não anexada', async () => {
    await store.transaction(async () => {
      await store.putRow('meal', uuid(1), 1, meal(1, { eatenAt: '2027-03-01T13:00:00.000Z', kcal: 300 }));
      await store.putRow('meal', uuid(2), 1, meal(2, { eatenAt: '2027-03-01T14:00:00.000Z', kcal: null, proteinG: null, carbsG: null, fatG: null }));
      await store.putRow('meal', uuid(3), 1, meal(3, { eatenAt: '2027-02-28T14:00:00.000Z' }));
    });
    render(day());
    expect(await screen.findByText(t.withoutValue(1))).toBeTruthy();
    const card = screen.getByTestId('meal-day-totals');
    expect(card.getAttribute('aria-label')).toBe(t.summary('300', '30', '50,5', '10'));
    expect([...card.children].map((col) => col.textContent)).toEqual(['300kcal', '30Proteína (g)', '50,5Carboidrato (g)', '10Gordura (g)']);
    expect(screen.queryByText(/refeicao-sentinela-3/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t.previousDay }));
    expect(await screen.findByText(/refeicao-sentinela-3/)).toBeTruthy();
  });

  it('erro de leitura do aparelho, com nova tentativa', async () => {
    const getRows = vi.spyOn(store, 'getRows').mockRejectedValue(new Error('banco fechado'));
    render(day());
    expect((await screen.findByRole('alert')).textContent).toContain(messages.state.error);
    getRows.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: messages.state.retry }));
    expect(await screen.findByText(t.empty)).toBeTruthy();
  });

  it('sem internet: a lista do aparelho continua e o aviso aparece', async () => {
    packOnline = false;
    render(day());
    expect(await screen.findByText(t.offline)).toBeTruthy();
    expect(screen.getByText(t.empty)).toBeTruthy();
  });

  it('sem permissão: conta que não é de aluno', async () => {
    render(day(false));
    expect((await screen.findByRole('alert')).textContent).toContain(messages.state.forbidden);
  });

  it('autorização ausente pede (f) com "Ativar" e "Agora não"; revogada ou com texto novo mostra "Autorização desativada" e esconde os registros', async () => {
    await store.transaction(() => store.putRow('meal', uuid(1), 1, meal(1)));
    for (const diary of ['none', 'declined', 'revoked', 'stale'] as const) {
      pack = diaryPack(diary);
      await savePack(store, pack);
      const view = render(day());
      expect(await screen.findByText(diary === 'revoked' || diary === 'stale' ? t.consentOff : t.consentTitle)).toBeTruthy();
      expect(screen.queryByText(/refeicao-sentinela/)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: t.consentGo }));
      fireEvent.click(screen.getByRole('button', { name: t.consentLater }));
      view.unmount();
    }
    expect(handlers.onConsent).toHaveBeenCalledTimes(4);
    expect(handlers.onLater).toHaveBeenCalledTimes(4);
  });

  describe('formulário', () => {
    const fake: ProcessedPhoto = { uri: 'data:image/jpeg;base64,/9j/', width: 1600, height: 1200, bytes: 6 };
    const deps = (upload: () => Promise<UploadAnswer>) => ({
      photos: { upload: vi.fn(upload), link: vi.fn(async () => ({ ok: false as const, reason: 'gone' as const })) } satisfies PhotoApi,
      source: { pick: vi.fn(async () => ({ uri: 'blob:original', width: 4000, height: 3000 })) },
      processor: { process: vi.fn(async () => fake), discard: vi.fn(async (_uri: string) => undefined) },
    });
    const form = (d: ReturnType<typeof deps>, onDone = vi.fn()) =>
      provide(createElement(MealFormScreen, { meal: null, deps: d, isAthlete: true, onDone, onConsent: handlers.onConsent, now: () => NOW }));
    const fill = () => {
      fireEvent.click(screen.getByRole('radio', { name: t.kinds.lunch }));
      fireEvent.change(screen.getByLabelText(t.fields.description), { target: { value: 'refeicao-sentinela-7f3a' } });
      fireEvent.change(screen.getByLabelText(t.fields.kcal), { target: { value: '450' } });
    };
    const rows = () => store.getRows<MealData>('meal');
    // No react-native-web, o Pressable só recebe o `disabled` e o `onPress` novos num efeito passivo, que o React roda depois de mudar o DOM.
    // A foto pronta chega depois de um `await`; o DOM já mostra "Salvar" livre, mas o botão ainda está ocupado e ignora o clique.
    // `settle` deixa o React rodar esses efeitos antes do clique. No aparelho, o React Native aplica a configuração na mesma hora.
    const settle = () => act(async () => {});

    it('sem (f) mostra o pedido e não grava nada', async () => {
      pack = diaryPack('none');
      await savePack(store, pack);
      render(form(deps(async () => ({ ok: false, reason: 'error' }))));
      expect(await screen.findByText(t.consentTitle)).toBeTruthy();
      expect(screen.queryByLabelText(t.fields.description)).toBeNull();
      expect(await rows()).toEqual([]);
      expect(await store.outbox.count()).toBe(0);
    });

    it('salva sem foto: linha local e item na fila com rev 1; campos com rótulo e alvo de 44', async () => {
      const onDone = vi.fn();
      render(form(deps(async () => ({ ok: false, reason: 'error' })), onDone));
      await screen.findByLabelText(t.fields.description);
      expectTouchTargets();
      fill();
      fireEvent.click(screen.getByRole('button', { name: t.save }));
      await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
      const [row] = await rows();
      expect(row).toMatchObject({ rev: 1, data: { description: 'refeicao-sentinela-7f3a', kcal: 450, kind: 'lunch', photoId: null, eatenAt: '2027-03-01T15:00:00.000Z' } });
      expect((await store.outbox.peek(ALL)).map(({ entity, rev }) => [entity, rev])).toEqual([['meal', 1]]);
    });

    it('foto: reduzida antes do envio; falha mantém o formulário com "Tentar de novo" e "Salvar sem foto"; nova tentativa leva o photoId', async () => {
      const onDone = vi.fn();
      let answer: UploadAnswer = { ok: false, reason: 'storage' };
      const d = deps(async () => answer);
      render(form(d, onDone));
      await screen.findByLabelText(t.fields.description);
      fill();
      fireEvent.click(screen.getByRole('button', { name: t.library }));
      expect(await screen.findByText(t.photoReady)).toBeTruthy();
      expect(d.processor.process).toHaveBeenCalledWith('blob:original', 4000, 3000);
      await settle();
      fireEvent.click(screen.getByRole('button', { name: t.save }));
      expect(await screen.findByText(t.photoFailed)).toBeTruthy();
      expect(d.photos.upload).toHaveBeenCalledWith(fake);
      expect((screen.getByLabelText(t.fields.description) as HTMLTextAreaElement).value).toBe('refeicao-sentinela-7f3a');
      expect(await rows()).toEqual([]);
      expect(screen.getByRole('button', { name: t.photoSkip })).toBeTruthy();
      answer = { ok: true, photo: { id: uuid(55), purpose: 'meal', angle: null, takenOn: null, width: 1600, height: 1200, bytes: 6, createdAt: '2027-03-01T15:00:00.000Z' } };
      await settle();
      fireEvent.click(screen.getByRole('button', { name: t.photoRetry }));
      await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
      expect((await rows())[0]?.data.photoId).toBe(uuid(55));
      // Enviada e guardada: a cópia do seletor saiu na redução e o JPEG reduzido sai antes de fechar a tela.
      expect(d.processor.discard.mock.calls.map(([uri]) => uri)).toEqual(['blob:original', fake.uri]);
      expect(d.processor.discard.mock.invocationCallOrder[1]).toBeLessThan(onDone.mock.invocationCallOrder[0]!);
    });

    it('a foto descartada sai do cache: "Remover foto", troca de foto e saída do formulário sem salvar', async () => {
      const d = deps(async () => ({ ok: false, reason: 'error' }));
      const second: ProcessedPhoto = { ...fake, uri: 'file:///cache/ImageManipulator/segunda.jpg' };
      d.processor.process.mockResolvedValueOnce(fake).mockResolvedValueOnce(second).mockResolvedValueOnce(fake);
      const view = render(form(d));
      await screen.findByLabelText(t.fields.description);
      const discarded = () => d.processor.discard.mock.calls.map(([uri]) => uri).filter((uri) => uri !== 'blob:original');
      fireEvent.click(screen.getByRole('button', { name: t.library }));
      await screen.findByText(t.photoReady);
      await settle();
      fireEvent.click(screen.getByRole('button', { name: t.photoRemove }));
      await waitFor(() => expect(discarded()).toEqual([fake.uri]));
      expect(screen.queryByText(t.photoReady)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: t.camera }));
      await screen.findByText(t.photoReady);
      await settle();
      fireEvent.click(screen.getByRole('button', { name: t.library }));
      await waitFor(() => expect(discarded()).toEqual([fake.uri, second.uri]));
      view.unmount();
      expect(discarded()).toEqual([fake.uri, second.uri, fake.uri]);
      expect(await rows()).toEqual([]);
    });

    it('"Salvar sem foto" grava a refeição sem photoId', async () => {
      const onDone = vi.fn();
      const d = deps(async () => ({ ok: false, reason: 'offline' }));
      render(form(d, onDone));
      await screen.findByLabelText(t.fields.description);
      fill();
      fireEvent.click(screen.getByRole('button', { name: t.camera }));
      await screen.findByText(t.photoReady);
      await settle();
      fireEvent.click(screen.getByRole('button', { name: t.save }));
      const skip = await screen.findByRole('button', { name: t.photoSkip });
      await settle();
      fireEvent.click(skip);
      await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
      expect((await rows())[0]?.data.photoId).toBeNull();
      // O aluno desistiu da foto: o JPEG reduzido sai do cache.
      expect(d.processor.discard).toHaveBeenCalledWith(fake.uri);
    });

    it('teto de fotos (409 PHOTO_LIMIT_REACHED): avisa para apagar uma foto; sem "Tentar de novo"; "Salvar sem foto" grava a refeição', async () => {
      const onDone = vi.fn();
      const d = deps(async () => ({ ok: false, reason: 'limit' }));
      render(form(d, onDone));
      await screen.findByLabelText(t.fields.description);
      fill();
      fireEvent.click(screen.getByRole('button', { name: t.library }));
      await screen.findByText(t.photoReady);
      await settle();
      fireEvent.click(screen.getByRole('button', { name: t.save }));
      expect(await screen.findByText('Você chegou ao limite de fotos. Apague uma foto para enviar outra.')).toBeTruthy();
      expect(screen.getByText(t.photoFailed)).toBeTruthy();
      expect(screen.queryByRole('button', { name: t.photoRetry })).toBeNull();
      expect(d.photos.upload).toHaveBeenCalledOnce();
      expect(await rows()).toEqual([]);
      await settle();
      fireEvent.click(screen.getByRole('button', { name: t.photoSkip }));
      await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
      expect((await rows())[0]?.data.photoId).toBeNull();
      expect(d.photos.upload).toHaveBeenCalledOnce();
    });

    it('sem internet: "Câmera" e "Galeria" desligadas, com o motivo; salvar continua', async () => {
      packOnline = false;
      render(form(deps(async () => ({ ok: false, reason: 'offline' }))));
      expect(await screen.findByText(t.photoNeedsInternet)).toBeTruthy();
      expect(screen.getByRole('button', { name: t.camera }).getAttribute('aria-disabled')).toBe('true');
      expect(screen.getByRole('button', { name: t.library }).getAttribute('aria-disabled')).toBe('true');
    });
  });

  it('cartão de resumo isolado', () => {
    render(createElement(DaySummary, { meals: [{ ...meal(1, { kcal: 100, proteinG: 1, carbsG: 2, fatG: 3 }), id: 'a', rev: 1 }] }));
    expect(screen.getByTestId('meal-day-totals').getAttribute('aria-label')).toBe(t.summary('100', '1', '2', '3'));
  });
});

it('CONSENT_LOCAL_DATA liga health_diary à entidade meal', () => {
  // A HIST-ET-025 acrescenta `measurement` ao mesmo tipo; `chart.spec.ts` confere a lista inteira.
  expect(CONSENT_LOCAL_DATA.health_diary).toContain('meal');
});

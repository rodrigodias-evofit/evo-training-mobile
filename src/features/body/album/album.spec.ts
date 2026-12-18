import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '@/api/client';
import { MemoryStore } from '@/core/db/memory-store';
import { messages } from '@/core/i18n/messages.pt-BR';
import { ExpoPhotoProcessor } from '@/core/media/expo-photo-processor';
import type { PhotoProcessor, PhotoSource } from '@/core/media/photo-source';
import { createPhotoApi, type AlbumFields, type PhotoApi, type PhotoDto, type UploadAnswer } from '@/core/media/photo-upload';
import { CONSENT_LOCAL_DATA, refreshPack } from '@/core/sync/pack';
import { SyncProvider } from '@/core/sync/sync-provider';
import { packWith, savePack, setup, STORES, uuid } from '@/core/sync/testing/harness';
import type { OfflinePack, PackApi } from '@/core/sync/types';
import { API, expectTouchTargets, refused } from '@/test/screen';
import { server } from '@/test/setup';
import type { MeasurementDto } from '../measurements/series';
import { AddPhotoScreen, parseAddForm, type AlbumPhotoDeps } from './add-photo-form';
import { loadImage, toBase64, type AlbumPhoto, type Fetcher } from './album-api';
import { ALBUM_PHOTO, AlbumProvider, groupByDate, pairsFor, readAlbum, replaceAlbum } from './album-store';
import { CompareScreen, PhotoScreen } from './compare-view';
import { AlbumScreen } from './photo-grid';

// A imagem do álbum não pode ir para arquivo nem para a galeria: os dois módulos falsos contam qualquer uso.
const spy = vi.hoisted(() => ({ files: [] as string[], library: [] as string[], resize: [] as unknown[] }));
vi.mock('expo-file-system', () => {
  class File {
    size = 1234;
    constructor(...args: unknown[]) { spy.files.push(`new File ${args.length}`); }
    write() { spy.files.push('write'); }
    create() { spy.files.push('create'); }
    copy() { spy.files.push('copy'); }
    move() { spy.files.push('move'); }
  }
  class Directory {
    constructor() { spy.files.push('new Directory'); }
    create() { spy.files.push('create dir'); }
  }
  return {
    File, Directory, Paths: { cache: {}, document: {} },
    downloadAsync: async () => void spy.files.push('downloadAsync'),
    writeAsStringAsync: async () => void spy.files.push('writeAsStringAsync'),
    copyAsync: async () => void spy.files.push('copyAsync'),
  };
});
vi.mock('expo-media-library', () => ({
  saveToLibraryAsync: async () => void spy.library.push('saveToLibraryAsync'),
  createAssetAsync: async () => void spy.library.push('createAssetAsync'),
}));
vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
  ImageManipulator: {
    manipulate: () => {
      const context = {
        resize(size: unknown) { spy.resize.push(size); return context; },
        renderAsync: async () => ({ saveAsync: async () => ({ uri: 'file:///reduzida.jpg', width: 1600, height: 1200 }), release: () => undefined }),
        release: () => undefined,
      };
      return context;
    },
  },
}));

// O formulário do React Native na web leva perto de 1 s para redesenhar com a suíte toda rodando (L-124).
configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 20_000 });

const t = messages.album;
type AlbumConsent = OfflinePack['consents']['album'];
const albumPack = (album: AlbumConsent, change: Partial<OfflinePack['consents']> = {}): OfflinePack => {
  const base = packWith();
  return { ...base, consents: { ...base.consents, album, ...change } };
};
const packOf = (pack: OfflinePack, etag = `"${pack.consents.album}"`): PackApi => ({
  getPack: async () => ({ status: 200, etag, pack }),
});

/** Quatro fotos em duas datas: frente e lado em 10/01, frente e costas em 03/01. */
const photo = (n: number, angle: AlbumPhoto['angle'], takenOn: string, minute = n): AlbumPhoto => ({
  photoId: uuid(2600 + n), angle, takenOn, width: 1200, height: 1600, createdAt: `2027-01-10T12:${String(minute).padStart(2, '0')}:00.000Z`,
});
const P1 = photo(1, 'front', '2027-01-10');
const P2 = photo(2, 'side', '2027-01-10');
const P3 = photo(3, 'front', '2027-01-03');
const P4 = photo(4, 'back', '2027-01-03');
const ALL4 = [P1, P2, P3, P4];
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
const DATA_URI = `data:image/jpeg;base64,${Buffer.from(JPEG).toString('base64')}`;
const linkPath = (id: string, n: number) => `/v1/photos/${id}/content?exp=${1_800_000_000 + n}&u=x.y&sig=${'a'.repeat(64)}`;
const measurement = (measuredOn: string, weightKg: number, waistCm: number | null = null): MeasurementDto => ({
  id: uuid(2690), measuredOn, weightKg, waistCm, hipCm: null, chestCm: null, armCm: null, thighCm: null, rev: 1, createdAt: '2027-01-10T12:00:00.000Z',
});

describe('cópia do álbum no aparelho (critério 14, L-49 e L-55)', () => {
  it('CONSENT_LOCAL_DATA liga album à entidade album_photo', () => {
    expect(CONSENT_LOCAL_DATA.album).toEqual(['album_photo']);
  });

  describe.each(STORES)('%s', (_, makeStore) => {
    it('revoked apaga as linhas album_photo; stale, declined, none e granted não apagam; nada mais muda', async () => {
      const { store } = await setup(makeStore);
      await replaceAlbum(store, ALL4);
      await store.transaction(() => store.putRow('measurement', uuid(1), 1, { measuredOn: '2027-01-10' }));
      for (const album of ['stale', 'declined', 'none', 'granted'] as const) {
        await refreshPack(packOf(albumPack(album)), store);
        expect(await readAlbum(store)).toHaveLength(4);
      }
      await refreshPack(packOf(albumPack('revoked')), store);
      expect(await store.getRows(ALBUM_PHOTO)).toEqual([]);
      expect(await readAlbum(store)).toEqual([]);
      expect(await store.getRows('measurement')).toHaveLength(1);
    });

    it('a lista do servidor troca a cópia: foto que o servidor não tem mais sai; a ordem é data e depois hora, decrescentes', async () => {
      const { store } = await setup(makeStore);
      await replaceAlbum(store, ALL4);
      await replaceAlbum(store, [P3, P1]);
      expect((await readAlbum(store)).map(({ photoId }) => photoId)).toEqual([P1.photoId, P3.photoId]);
      expect((await store.getRows(ALBUM_PHOTO)).map(({ data }) => Object.keys(data as object).sort())).toEqual([
        ['angle', 'createdAt', 'height', 'takenOn', 'width'], ['angle', 'createdAt', 'height', 'takenOn', 'width'],
      ]);
    });
  });
});

describe('funções puras', () => {
  it('agrupa por data e a segunda foto da comparação é só do mesmo ângulo', () => {
    expect(groupByDate(ALL4).map(({ date, items }) => [date, items.map(({ angle }) => angle)])).toEqual([
      ['2027-01-10', ['side', 'front']], ['2027-01-03', ['back', 'front']],
    ]);
    expect(pairsFor(ALL4, P1)).toEqual([P3]);
    expect(pairsFor(ALL4, P2)).toEqual([]);
  });

  it('formulário: ângulo obrigatório; data de hoje por padrão; futuro, antes de 2000 e data inexistente recusados; foto obrigatória', () => {
    const photoReady = { uri: 'file:///reduzida.jpg', width: 1600, height: 1200, bytes: 1000 };
    const today = '2027-01-20';
    expect(parseAddForm({ angle: 'front', date: '20/01/2027', photo: photoReady }, today)).toEqual({ ok: true, angle: 'front', takenOn: today, photo: photoReady });
    expect(parseAddForm({ angle: null, date: '21/01/2027', photo: null }, today)).toEqual({ ok: false, errors: { angle: 'angle', date: 'future', photo: 'photo' } });
    expect(parseAddForm({ angle: 'side', date: '31/12/1999', photo: photoReady }, today)).toEqual({ ok: false, errors: { date: 'tooOld' } });
    expect(parseAddForm({ angle: 'back', date: '30/02/2027', photo: photoReady }, today)).toEqual({ ok: false, errors: { date: 'date' } });
  });

  it('loadImage: pede sem cache e devolve a imagem só na memória (data:); 410, 403 e 404 viram motivos', async () => {
    const asked: RequestInit[] = [];
    const reply = (status: number, type = 'image/jpeg'): Fetcher => async (_, init) => {
      asked.push(init);
      return new Response(status === 200 ? JPEG : null, { status, headers: { 'content-type': type } });
    };
    expect(await loadImage('http://api.test/x', reply(200))).toEqual({ ok: true, uri: DATA_URI });
    expect(asked[0]).toEqual({ cache: 'no-store' });
    expect(await loadImage('http://api.test/x', reply(410))).toEqual({ ok: false, reason: 'expired' });
    expect(await loadImage('http://api.test/x', reply(403))).toEqual({ ok: false, reason: 'consent' });
    expect(await loadImage('http://api.test/x', reply(404))).toEqual({ ok: false, reason: 'gone' });
    expect(await loadImage('http://api.test/x', reply(200, 'text/html'))).toEqual({ ok: false, reason: 'error' });
    expect(await loadImage('http://api.test/x', async () => { throw new TypeError('rede'); })).toEqual({ ok: false, reason: 'offline' });
  });

  it('base64 igual ao do Node', () => {
    for (const length of [0, 1, 2, 3, 4, 5, 255]) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 37 + 11) % 256);
      expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    }
  });
});

describe('telas do álbum (critérios 12 e 14)', () => {
  const A = 'aluno-a';
  const NOW = Date.parse('2027-01-20T15:00:00.000Z');
  let client: ApiClient;
  let store: MemoryStore;
  let pack: OfflinePack;
  let online: boolean;
  let items: AlbumPhoto[];
  let calls: { list: number; links: string[]; contents: string[]; deletes: (string | null)[]; packs: number };
  const isCurrentUser = (userId: string) => userId === A;
  const handlers = { onConsent: vi.fn(), onCoachConsent: vi.fn(), onAdd: vi.fn(), onCompare: vi.fn(), onOpen: vi.fn(), onBack: vi.fn(), onDone: vi.fn() };
  const provide = (child: ReactElement) =>
    createElement(SyncProvider, { client, store, userId: A, isCurrentUser, now: () => NOW }, createElement(AlbumProvider, { client }, child));
  const album = (isAthlete = true) => provide(createElement(AlbumScreen, { isAthlete, ...handlers }));
  const photos = () => createPhotoApi(client, API, true);
  // No react-native-web, o `Pressable` recebe `disabled` e `onPress` novos num efeito passivo; `settle` deixa o efeito rodar (L-125).
  const settle = () => act(async () => {});
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const usePack = async (next: OfflinePack) => {
    pack = next;
    await savePack(store, next);
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    spy.files.length = 0;
    spy.library.length = 0;
    spy.resize.length = 0;
    client = createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' });
    store = new MemoryStore();
    await store.open(A);
    online = true;
    items = [...ALL4];
    calls = { list: 0, links: [], contents: [], deletes: [], packs: 0 };
    await usePack(albumPack('granted'));
    server.use(
      http.get(`${API}/healthz`, () => (online ? HttpResponse.json({ ok: true }) : HttpResponse.error())),
      http.get(`${API}/v1/athletes/me/offline-pack`, () => {
        calls.packs += 1;
        return online ? HttpResponse.json(pack, { headers: { ETag: `"${pack.consents.album}"` } }) : HttpResponse.error();
      }),
      http.post(`${API}/v1/sync/batch`, () => HttpResponse.error()),
      http.get(`${API}/v1/athletes/me/album`, () => {
        calls.list += 1;
        return online ? HttpResponse.json({ items, nextCursor: null }) : HttpResponse.error();
      }),
      http.get(`${API}/v1/photos/:id/link`, ({ params }) => {
        calls.links.push(String(params.id));
        return HttpResponse.json({ url: linkPath(String(params.id), calls.links.length), expiresAt: '2027-01-20T15:05:00.000Z' });
      }),
      http.get(`${API}/v1/photos/:id/content`, ({ params }) => {
        calls.contents.push(String(params.id));
        return HttpResponse.arrayBuffer(JPEG.buffer, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store' } });
      }),
    );
  });
  afterEach(() => {
    // Nenhuma tela do álbum toca em arquivo ou na galeria.
    expect(spy.files).toEqual([]);
    expect(spy.library).toEqual([]);
  });

  describe('sem (c)', () => {
    it.each(['none', 'declined', 'revoked', 'stale'] as const)('%s: nenhuma foto nem botão de adicionar; "Ativar" leva à autorização; a rota 93 não é chamada', async (state) => {
      await replaceAlbum(store, ALL4);
      await usePack(albumPack(state));
      render(album());
      const off = state === 'revoked' || state === 'stale';
      expect(await screen.findByText(off ? t.consentOff : t.consentTitle)).toBeTruthy();
      expect(screen.queryByRole('button', { name: t.add })).toBeNull();
      expect(screen.queryByRole('link', { name: t.openLabel('frente', '10/01/2027') })).toBeNull();
      expect(screen.queryByText('10/01/2027')).toBeNull();
      expect(screen.queryByRole('button', { name: t.removeAll }) !== null).toBe(off); // L-22: com a autorização desligada, ainda dá para apagar
      expectTouchTargets();
      press(t.consentGo);
      expect(handlers.onConsent).toHaveBeenCalledOnce();
      expect(calls.list).toBe(0);
    });

    it('stale esconde, não apaga; depois do novo aceite as fotos voltam (L-55)', async () => {
      await replaceAlbum(store, ALL4);
      await usePack(albumPack('stale'));
      const view = render(album());
      expect(await screen.findByText(t.consentOff)).toBeTruthy();
      expect(screen.getByText(messages.consents.staleHelp)).toBeTruthy();
      expect(await readAlbum(store)).toHaveLength(4);
      view.unmount();
      await usePack(albumPack('granted'));
      online = false; // sem internet: a lista vem só da cópia do aparelho
      render(album());
      expect(await screen.findByRole('link', { name: t.openLabel('frente', '10/01/2027') })).toBeTruthy();
      expect(screen.getByText(t.offline)).toBeTruthy();
    });

    it('revogada: "Apagar o álbum inteiro" chama a rota 95 sem ids, mesmo sem a autorização', async () => {
      await usePack(albumPack('revoked'));
      server.use(http.delete(`${API}/v1/athletes/me/album`, ({ request }) => {
        calls.deletes.push(new URL(request.url).searchParams.get('ids'));
        return HttpResponse.json({ deleted: 3 }, { status: 202 });
      }));
      render(album());
      fireEvent.click(await screen.findByRole('button', { name: t.removeAll }));
      expect(await screen.findByText(t.removeQuestion(null))).toBeTruthy();
      press(t.removeConfirm);
      expect(await screen.findByText(t.removed)).toBeTruthy();
      expect(calls.deletes).toEqual([null]);
    });
  });

  describe('lista e seis estados', () => {
    it('com (c): fotos por data com o ângulo, texto fixo, atalho do treinador; alvos de 44 e rótulos sem nome do aluno', async () => {
      render(album());
      expect(await screen.findByRole('link', { name: t.openLabel('frente', '10/01/2027') })).toBeTruthy();
      expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual([t.title, t.count(4), '10/01/2027', '03/01/2027']);
      expect(screen.getByText(t.privacy)).toBeTruthy();
      for (const name of [t.openLabel('lado', '10/01/2027'), t.openLabel('frente', '03/01/2027'), t.openLabel('costas', '03/01/2027')]) {
        expect(screen.getByRole('link', { name })).toBeTruthy();
      }
      expectTouchTargets();
      expect(document.body.innerHTML).not.toContain('Aluno Exemplo');
      fireEvent.click(screen.getByRole('link', { name: /^Autorização do treinador/ }));
      expect(handlers.onCoachConsent).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByRole('link', { name: t.openLabel('frente', '10/01/2027') }));
      expect(handlers.onOpen).toHaveBeenCalledWith(P1.photoId);
      press(t.add);
      press(t.compare);
      expect([handlers.onAdd, handlers.onCompare].map((fn) => fn.mock.calls.length)).toEqual([1, 1]);
      expect(calls.links).toEqual([]); // a lista nunca abre imagem
    });

    it('com a autorização do treinador ativa, o texto diz que o treinador vê as fotos', async () => {
      await usePack(albumPack('granted', { album_coach: 'granted' }));
      render(album());
      expect(await screen.findByText(t.coachSees)).toBeTruthy();
      expect(screen.queryByText(t.privacy)).toBeNull();
    });

    it('vazio: "Nenhuma foto no álbum." com "Adicionar foto"', async () => {
      items = [];
      render(album());
      expect(await screen.findByText(t.empty)).toBeTruthy();
      expect(screen.getByRole('button', { name: t.add })).toBeTruthy();
      expect(screen.queryByRole('button', { name: t.compare })).toBeNull();
      expectTouchTargets();
    });

    it('carregando enquanto a rota 93 não responde', async () => {
      server.use(http.get(`${API}/v1/athletes/me/album`, () => new Promise<never>(() => undefined)));
      render(album());
      await waitFor(() => expect(calls.packs).toBeGreaterThan(0));
      expect(screen.getByText(messages.state.loading)).toBeTruthy();
    });

    it('erro, com nova tentativa', async () => {
      server.use(http.get(`${API}/v1/athletes/me/album`, () => refused(500, 'INTERNAL'), { once: true }));
      render(album());
      expect((await screen.findByRole('alert')).textContent).toContain(messages.state.error);
      expectTouchTargets();
      press(messages.state.retry);
      expect(await screen.findByRole('link', { name: t.openLabel('frente', '10/01/2027') })).toBeTruthy();
    });

    it('sem internet e sem cópia: aviso com nova tentativa', async () => {
      online = false;
      render(album());
      expect(await screen.findByText(messages.state.offline)).toBeTruthy();
      expect(screen.getByText(t.offlineEmpty)).toBeTruthy();
      expectTouchTargets();
      online = true;
      press(messages.state.retry);
      expect(await screen.findByRole('link', { name: t.openLabel('frente', '10/01/2027') })).toBeTruthy();
    });

    it('sem acesso: conta que não é de aluno, ou a rota 93 responde FORBIDDEN', async () => {
      const view = render(album(false));
      expect((await screen.findByRole('alert')).textContent).toContain(messages.state.forbidden);
      view.unmount();
      server.use(http.get(`${API}/v1/athletes/me/album`, () => refused(403, 'FORBIDDEN')));
      render(album());
      expect((await screen.findByRole('alert')).textContent).toContain(messages.state.forbidden);
    });

    it('autorização recusada pelo servidor (texto novo): pede a autorização do álbum e lê o pacote de novo', async () => {
      let packsAtRefusal = -1;
      server.use(http.get(`${API}/v1/athletes/me/album`, () => {
        packsAtRefusal = calls.packs;
        return refused(403, 'CONSENT_REQUIRED', [{ kinds: ['album'] }]);
      }));
      render(album());
      expect((await screen.findByRole('alert')).textContent).toContain(messages.state.consentNeeded(t.consentNeeded.missing));
      await waitFor(() => expect(calls.packs).toBeGreaterThan(packsAtRefusal));
      press(messages.state.consentGo);
      expect(handlers.onConsent).toHaveBeenCalledOnce();
    });
  });

  describe('apagar', () => {
    async function pick(...names: string[]) {
      fireEvent.click(await screen.findByRole('button', { name: t.select }));
      for (const name of names) fireEvent.click(await screen.findByRole('checkbox', { name }));
      await settle();
    }

    it('duas fotos: a confirmação diz quantas, a lista tira na hora e devolve se a rota 95 falha', async () => {
      let answer: (response: Response) => void = () => undefined;
      server.use(http.delete(`${API}/v1/athletes/me/album`, ({ request }) => {
        calls.deletes.push(new URL(request.url).searchParams.get('ids'));
        return new Promise<Response>((resolve) => void (answer = resolve));
      }));
      render(album());
      await pick(t.selectLabel('frente', '10/01/2027'), t.selectLabel('lado', '10/01/2027'));
      press(t.removeSelected(2));
      expect(await screen.findByText(t.removeQuestion(2))).toBeTruthy();
      await settle();
      press(t.removeConfirm);
      // Antes da resposta, as duas fotos já saíram da tela.
      await waitFor(() => expect(calls.deletes).toEqual([`${P1.photoId},${P2.photoId}`]));
      expect(screen.queryByText('10/01/2027')).toBeNull();
      expect(screen.getByRole('link', { name: t.openLabel('frente', '03/01/2027') })).toBeTruthy();
      answer(refused(500, 'INTERNAL'));
      expect(await screen.findByText(t.removeFailed)).toBeTruthy();
      expect(await screen.findByRole('link', { name: t.openLabel('frente', '10/01/2027') })).toBeTruthy();
      expect(await readAlbum(store)).toHaveLength(4);
    });

    it('sucesso: as fotos somem, a lista avisa o prazo de 24 horas e a cópia do aparelho também perde as linhas', async () => {
      server.use(http.delete(`${API}/v1/athletes/me/album`, ({ request }) => {
        calls.deletes.push(new URL(request.url).searchParams.get('ids'));
        items = items.filter(({ photoId }) => photoId !== P4.photoId);
        return HttpResponse.json({ deleted: 1 }, { status: 202 });
      }));
      render(album());
      await pick(t.selectLabel('costas', '03/01/2027'));
      press(t.removeSelected(1));
      await settle();
      press(t.removeConfirm);
      expect(await screen.findByText(t.removed)).toBeTruthy();
      expect(screen.queryByRole('link', { name: t.openLabel('costas', '03/01/2027') })).toBeNull();
      expect((await readAlbum(store)).map(({ photoId }) => photoId)).not.toContain(P4.photoId);
      expect(calls.deletes).toEqual([P4.photoId]);
    });

    it('o álbum inteiro: a confirmação diz 4 fotos e a rota 95 vai sem ids', async () => {
      server.use(http.delete(`${API}/v1/athletes/me/album`, ({ request }) => {
        calls.deletes.push(new URL(request.url).searchParams.get('ids'));
        return HttpResponse.json({ deleted: 4 }, { status: 202 });
      }));
      render(album());
      await pick();
      press(t.removeAll);
      expect(await screen.findByText(t.removeQuestion(4))).toBeTruthy();
      await settle();
      press(t.removeConfirm);
      expect(await screen.findByText(t.empty)).toBeTruthy(); // some antes da resposta
      expect(await screen.findByText(t.removed)).toBeTruthy();
      expect(calls.deletes).toEqual([null]);
    });

    it('sem internet, apagar fica desligado com o motivo', async () => {
      await replaceAlbum(store, ALL4);
      online = false;
      render(album());
      await pick(t.selectLabel('frente', '10/01/2027'));
      expect(screen.getByText(t.removeNeedsInternet)).toBeTruthy();
      expect(screen.getByRole('button', { name: t.removeSelected(1) }).getAttribute('aria-disabled')).toBe('true');
    });
  });

  describe('abrir uma foto', () => {
    const photoScreen = (photoId = P1.photoId) => provide(createElement(PhotoScreen, { photoId, photos: photos(), isAthlete: true, ...handlers }));

    it('busca o link de novo a cada abertura; a imagem vem para a memória (data:), com texto alternativo; nada vai para arquivo nem galeria', async () => {
      for (const round of [1, 2]) {
        const view = render(photoScreen());
        expect((await screen.findAllByRole('img', { name: t.alt('frente', '10/01/2027') })).length).toBeGreaterThan(0);
        expect(calls.links).toHaveLength(round);
        view.unmount();
      }
      expect(calls.contents).toEqual([P1.photoId, P1.photoId]);
    });

    it('link vencido (410) busca outro link uma vez; vencido de novo, a tela avisa sem repetir', async () => {
      let expired = 1;
      server.use(http.get(`${API}/v1/photos/:id/content`, ({ params }) => {
        calls.contents.push(String(params.id));
        if (expired-- > 0) return refused(410, 'LINK_EXPIRED');
        return HttpResponse.arrayBuffer(JPEG.buffer, { headers: { 'content-type': 'image/jpeg' } });
      }));
      const view = render(photoScreen());
      expect((await screen.findAllByRole('img', { name: t.alt('frente', '10/01/2027') })).length).toBeGreaterThan(0);
      expect([calls.links.length, calls.contents.length]).toEqual([2, 2]);
      view.unmount();
      calls.links.length = 0;
      calls.contents.length = 0;
      server.use(http.get(`${API}/v1/photos/:id/content`, ({ params }) => {
        calls.contents.push(String(params.id));
        return refused(410, 'LINK_EXPIRED');
      }));
      render(photoScreen());
      expect(await screen.findByText(t.photoUnavailable)).toBeTruthy();
      await settle();
      expect([calls.links.length, calls.contents.length]).toEqual([2, 2]);
    });

    it('"Apagar esta foto" pede confirmação de 1 foto, volta e a foto some da lista', async () => {
      server.use(http.delete(`${API}/v1/athletes/me/album`, ({ request }) => {
        calls.deletes.push(new URL(request.url).searchParams.get('ids'));
        return HttpResponse.json({ deleted: 1 }, { status: 202 });
      }));
      render(provide(createElement('div', null, createElement(PhotoScreen, { photoId: P2.photoId, photos: photos(), isAthlete: true, ...handlers }),
        createElement(AlbumScreen, { isAthlete: true, ...handlers }))));
      expect(await screen.findByRole('link', { name: t.openLabel('lado', '10/01/2027') })).toBeTruthy();
      fireEvent.click(await screen.findByRole('button', { name: t.removeThis }));
      expect(await screen.findByText(t.removeQuestion(1))).toBeTruthy();
      await settle();
      press(t.removeConfirm);
      expect(handlers.onBack).toHaveBeenCalledOnce();
      await waitFor(() => expect(screen.queryByRole('link', { name: t.openLabel('lado', '10/01/2027') })).toBeNull());
      await waitFor(() => expect(calls.deletes).toEqual([P2.photoId]));
    });

    it('foto que não existe mais: aviso e volta', async () => {
      render(photoScreen(uuid(2699)));
      expect(await screen.findByText(t.photoGone)).toBeTruthy();
      press(t.back);
      expect(handlers.onBack).toHaveBeenCalledOnce();
    });
  });

  describe('adicionar', () => {
    function deps(answer: UploadAnswer, log: string[] = []) {
      const processor = new ExpoPhotoProcessor(async () => 1234, async (uri) => void log.push(`apaga ${uri}`));
      const source: PhotoSource = { pick: async (from) => (log.push(`pick ${from}`), { uri: 'file:///original.jpg', width: 4000, height: 3000 }) };
      const spied: PhotoProcessor = { process: async (...args) => (log.push('process'), processor.process(...args)), discard: (uri) => processor.discard(uri) };
      const uploads: { photo: unknown; fields: AlbumFields | undefined }[] = [];
      const api: PhotoApi = {
        upload: async (photo, fields) => (log.push('upload'), uploads.push({ photo, fields }), answer),
        link: async () => ({ ok: false, reason: 'error' }),
      };
      return { deps: { photos: api, source, processor: spied }, uploads, log };
    }
    const dto = (change: Partial<PhotoDto> = {}): PhotoDto => ({
      id: uuid(2650), purpose: 'album', angle: 'side', takenOn: '2027-01-20', width: 1200, height: 1600, bytes: 1234, createdAt: '2027-01-20T15:00:00.000Z', ...change,
    });
    const form = (d: AlbumPhotoDeps) =>
      provide(createElement(AddPhotoScreen, { deps: d, isAthlete: true, onConsent: handlers.onConsent, onDone: handlers.onDone, now: () => NOW }));

    it('a foto passa pelo PhotoProcessor (1600 px, JPEG) antes do envio; envia ângulo e data; a foto nova entra na lista do aparelho', async () => {
      const { deps: d, uploads, log } = deps({ ok: true, photo: dto() });
      render(form(d));
      const date = (await screen.findByLabelText(t.fields.date)) as HTMLInputElement;
      expect(date.value).toBe('20/01/2027');
      expectTouchTargets();
      await settle();
      press(t.send);
      expect(await screen.findByText(t.errors.angle)).toBeTruthy();
      expect(screen.getByText(t.errors.photo)).toBeTruthy();
      fireEvent.click(screen.getByRole('radio', { name: t.angles.side }));
      fireEvent.change(date, { target: { value: '21012027' } });
      press(t.library);
      expect(await screen.findByText(t.photoReady)).toBeTruthy();
      await settle();
      press(t.send);
      expect(await screen.findByText(t.errors.future)).toBeTruthy();
      expect(uploads).toEqual([]);
      fireEvent.change(date, { target: { value: '20/01/2027' } });
      await settle();
      press(t.send);
      await waitFor(() => expect(handlers.onDone).toHaveBeenCalledOnce());
      // A cópia do seletor sai logo depois da redução; o JPEG reduzido sai depois do envio com sucesso.
      expect(log).toEqual(['pick library', 'process', 'apaga file:///original.jpg', 'upload', 'apaga file:///reduzida.jpg']);
      expect(spy.resize).toEqual([{ width: 1600, height: 1200 }]);
      expect(uploads).toEqual([{ photo: { uri: 'file:///reduzida.jpg', width: 1600, height: 1200, bytes: 1234 }, fields: { angle: 'side', takenOn: '2027-01-20' } }]);
      expect((await readAlbum(store)).map(({ photoId }) => photoId)).toContain(uuid(2650));
    });

    it('falha no envio mantém o formulário preenchido, com o motivo e "Tentar de novo"', async () => {
      const { deps: d, uploads } = deps({ ok: false, reason: 'storage' });
      render(form(d));
      fireEvent.click(await screen.findByRole('radio', { name: t.angles.back }));
      fireEvent.click(screen.getByRole('button', { name: t.camera }));
      expect(await screen.findByText(t.photoReady)).toBeTruthy();
      await settle();
      press(t.send);
      expect(await screen.findByText(t.failed)).toBeTruthy();
      expect(screen.getByText(t.failure.storage!)).toBeTruthy();
      expect(screen.getByRole('radio', { name: t.angles.back }).getAttribute('aria-checked')).toBe('true');
      expect((screen.getByLabelText(t.fields.date) as HTMLInputElement).value).toBe('20/01/2027');
      expect(screen.getByRole('button', { name: t.retry })).toBeTruthy();
      expect(uploads).toHaveLength(1);
      expect(handlers.onDone).not.toHaveBeenCalled();
    });

    it('teto de fotos (409 PHOTO_LIMIT_REACHED): avisa para apagar uma foto e desliga o envio, sem "Tentar de novo"', async () => {
      const { deps: d, uploads } = deps({ ok: false, reason: 'limit' });
      render(form(d));
      fireEvent.click(await screen.findByRole('radio', { name: t.angles.front }));
      fireEvent.click(screen.getByRole('button', { name: t.camera }));
      expect(await screen.findByText(t.photoReady)).toBeTruthy();
      await settle();
      press(t.send);
      expect(await screen.findByText('Você chegou ao limite de fotos. Apague uma foto para enviar outra.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: t.retry })).toBeNull();
      expect(screen.getByRole('button', { name: t.send }).getAttribute('aria-disabled')).toBe('true');
      press(t.send);
      await settle();
      expect(uploads).toHaveLength(1);
      expect(handlers.onDone).not.toHaveBeenCalled();
    });

    it('sem internet: câmera, galeria e enviar desligados, com o motivo', async () => {
      online = false;
      const { deps: d } = deps({ ok: true, photo: dto() });
      render(form(d));
      expect(await screen.findByText(t.sendNeedsInternet)).toBeTruthy();
      for (const name of [t.camera, t.library, t.send]) expect(screen.getByRole('button', { name }).getAttribute('aria-disabled')).toBe('true');
    });

    it('sem (c) não mostra o formulário', async () => {
      await usePack(albumPack('declined'));
      const { deps: d } = deps({ ok: true, photo: dto() });
      render(form(d));
      expect(await screen.findByText(t.consentTitle)).toBeTruthy();
      expect(screen.queryByLabelText(t.fields.date)).toBeNull();
    });
  });

  describe('comparar', () => {
    const compare = () => provide(createElement(CompareScreen, { photos: photos(), baseUrl: API, isAthlete: true, onConsent: handlers.onConsent }));
    const side = (p: AlbumPhoto, n: number, m: MeasurementDto | null) => ({
      photoId: p.photoId, takenOn: p.takenOn, angle: p.angle, link: { url: linkPath(p.photoId, 100 + n), expiresAt: '2027-01-20T15:05:00.000Z' }, measurements: m,
    });

    it('a segunda escolha só mostra fotos do mesmo ângulo; lado a lado com data, foto e medidas, ou "Sem medidas nesta data."', async () => {
      const asked: string[] = [];
      server.use(http.get(`${API}/v1/athletes/me/album/compare`, ({ request }) => {
        asked.push(new URL(request.url).search);
        return HttpResponse.json({ a: side(P1, 1, measurement('2027-01-10', 78.1, 81)), b: side(P3, 2, null) });
      }));
      render(compare());
      const first = await screen.findByRole('radiogroup', { name: t.compareFirst });
      // Só ângulos com duas fotos ou mais: a foto de lado e a de costas não servem para comparar.
      expect([...first.querySelectorAll('[role=radio]')].map((r) => r.getAttribute('aria-label'))).toEqual(['Frente, 10/01/2027', 'Frente, 03/01/2027']);
      fireEvent.click(screen.getByRole('radio', { name: 'Frente, 10/01/2027' }));
      const second = await screen.findByRole('radiogroup', { name: t.compareSecond });
      expect([...second.querySelectorAll('[role=radio]')].map((r) => r.getAttribute('aria-label'))).toEqual(['Frente, 03/01/2027']);
      expectTouchTargets();
      fireEvent.click(within(second).getByRole('radio', { name: 'Frente, 03/01/2027' }));
      await settle();
      press(t.compareGo);
      expect(await screen.findByText(t.side('10/01/2027'))).toBeTruthy();
      expect(screen.getByText(t.side('03/01/2027'))).toBeTruthy();
      expect((await screen.findAllByRole('img', { name: t.alt('frente', '10/01/2027') })).length).toBeGreaterThan(0);
      expect((await screen.findAllByRole('img', { name: t.alt('frente', '03/01/2027') })).length).toBeGreaterThan(0);
      expect(screen.getByText('Peso 78,1 kg')).toBeTruthy();
      expect(screen.getByText('Cintura 81,0 cm')).toBeTruthy();
      expect(screen.getByText(t.noMeasurements)).toBeTruthy();
      expect(asked).toEqual([`?a=${P1.photoId}&b=${P3.photoId}`]);
      expect(calls.links).toEqual([]); // os dois links vieram na rota 94
      expect(calls.contents.sort()).toEqual([P1.photoId, P3.photoId].sort());
    });

    it('COMPARE_INVALID mostra "Escolha duas fotos diferentes do mesmo ângulo."', async () => {
      server.use(http.get(`${API}/v1/athletes/me/album/compare`, () => refused(422, 'COMPARE_INVALID')));
      render(compare());
      fireEvent.click(await screen.findByRole('radio', { name: 'Frente, 10/01/2027' }));
      fireEvent.click(within(await screen.findByRole('radiogroup', { name: t.compareSecond })).getByRole('radio', { name: 'Frente, 03/01/2027' }));
      await settle();
      press(t.compareGo);
      expect(await screen.findByText(t.compareInvalid)).toBeTruthy();
    });

    it('sem duas fotos do mesmo ângulo, a tela explica', async () => {
      items = [P1, P2, P4];
      render(compare());
      expect(await screen.findByText(t.compareNeedsTwo)).toBeTruthy();
    });
  });
});

describe('a estimativa de gordura não aparece (critério 12)', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const root = join(here, '..', '..', '..', '..');
  const files = (dir: string): string[] =>
    readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.(tsx?|mjs|js)$/.test(entry.name))
      .map((entry) => relative(root, join(entry.parentPath, entry.name)));
  const self = relative(root, fileURLToPath(import.meta.url));
  const words = ['body-fat', 'bodyFat', 'gordura'];
  // Usos que existem por outros motivos e não chamam nem mostram a estimativa: a chave `bodyFatEstimate` de `/v1/features`
  // (HIST-ET-024), o nome da autorização (e) na tela de autorizações (HIST-ET-010) e a gordura em gramas da refeição (HIST-ET-023).
  const allowed: Record<string, number> = {
    'src/core/features/features-cache.ts:bodyFat': 3,
    'src/core/i18n/messages.pt-BR.ts:gordura': 5,
  };

  // Os testes (`*.spec.ts`) não vão para o aplicativo: o da análise de refeição confere que a chave chega desligada.
  it('app/ e src/ (menos src/api/schema.d.ts e os testes) não citam body-fat; bodyFat e gordura só nos usos conhecidos; o álbum não cita nenhuma', () => {
    const found: Record<string, number> = {};
    for (const file of [...files('app'), ...files('src')]) {
      if (file === 'src/api/schema.d.ts' || /\.spec\.tsx?$/.test(file)) continue;
      const lines = readFileSync(join(root, file), 'utf8').split('\n');
      for (const word of words) {
        const n = lines.filter((line) => line.includes(word)).length;
        if (n > 0) found[`${file}:${word}`] = n;
      }
    }
    expect(found).toEqual(allowed);
  });

  it('o álbum não grava arquivo, não usa a galeria e não escreve em console', () => {
    const album = [...files('src/features/body/album'), ...files('app/(tabs)/evolucao/album')].filter((file) => file !== self);
    expect(album.length).toBeGreaterThanOrEqual(12);
    for (const file of album) {
      const text = readFileSync(join(root, file), 'utf8');
      expect(text, file).not.toMatch(/expo-file-system|expo-media-library|expo-sharing|MediaLibrary|console\.|store\.put\(/);
    }
  });
});

import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ApiClient } from '@/api/client';
import type { LocalStore } from '@/core/db/local-store';
import type { PhotoDto } from '@/core/media/photo-upload';
import { useSync } from '@/core/sync/sync-provider';
import type { OfflinePack } from '@/core/sync/types';
import { deleteAlbumPhotos, fetchAlbum, type AlbumFailure, type AlbumPhoto, type Angle, type DeleteAnswer } from './album-api';

/**
 * Cópia dos metadados do álbum no aparelho (entidade `album_photo`, HIST-ET-026): ângulo, data, medidas da imagem e hora.
 * A imagem nunca fica no aparelho. A cópia só serve para a lista aparecer sem internet.
 * `refreshPack` apaga estas linhas quando o pacote chega com `album: 'revoked'` (L-49); com `stale` elas ficam, escondidas (L-55).
 * O álbum não tem operação na fila: adicionar e apagar exigem internet.
 */
export const ALBUM_PHOTO = 'album_photo';
type StoredPhoto = Omit<AlbumPhoto, 'photoId'>;

/** Só `granted` mostra o álbum. `stale`, `revoked`, `declined` e `none` escondem tudo (L-41, L-55). */
export const albumAllowed = (pack: Pick<OfflinePack, 'consents'> | null) => pack?.consents.album === 'granted';

/** Data mais nova primeiro; no mesmo dia, a foto enviada por último primeiro (a ordem da rota 93). */
export const sortAlbum = (items: readonly AlbumPhoto[]) =>
  [...items].sort((a, b) => b.takenOn.localeCompare(a.takenOn) || b.createdAt.localeCompare(a.createdAt) || b.photoId.localeCompare(a.photoId));

const stored = ({ angle, takenOn, width, height, createdAt }: AlbumPhoto): StoredPhoto => ({ angle, takenOn, width, height, createdAt });

export async function readAlbum(store: LocalStore): Promise<AlbumPhoto[]> {
  const rows = await store.getRows<StoredPhoto>(ALBUM_PHOTO);
  return sortAlbum(rows.map(({ id, data }) => ({ photoId: id, ...stored({ ...data, photoId: id }) })));
}

/** Troca a cópia pela lista do servidor: linha que o servidor não tem mais sai. */
export const replaceAlbum = (store: LocalStore, items: readonly AlbumPhoto[]) =>
  store.transaction(async () => {
    const keep = new Set(items.map(({ photoId }) => photoId));
    for (const row of await store.getRows(ALBUM_PHOTO)) if (!keep.has(row.id)) await store.delRow(ALBUM_PHOTO, row.id);
    for (const item of items) await store.putRow(ALBUM_PHOTO, item.photoId, 1, stored(item));
  });

/** Foto nova, devolvida pela rota 88. */
export const putAlbumPhoto = (store: LocalStore, photo: AlbumPhoto) => store.transaction(() => store.putRow(ALBUM_PHOTO, photo.photoId, 1, stored(photo)));

/** Tira as linhas e devolve o que saiu, para restaurar se a rota 95 falhar. */
export const dropAlbumPhotos = (store: LocalStore, ids: readonly string[]) =>
  store.transaction(async () => {
    const wanted = new Set(ids);
    const rows = (await store.getRows<StoredPhoto>(ALBUM_PHOTO)).filter(({ id }) => wanted.has(id));
    for (const row of rows) await store.delRow(ALBUM_PHOTO, row.id);
    return rows;
  });

const restoreRows = (store: LocalStore, rows: readonly { id: string; data: StoredPhoto }[]) =>
  store.transaction(async () => {
    for (const row of rows) await store.putRow(ALBUM_PHOTO, row.id, 1, row.data);
  });

/** `PhotoDto` da rota 88 como linha do álbum. Nulo quando a foto não é de álbum. */
export function albumPhotoOf(photo: PhotoDto): AlbumPhoto | null {
  if (photo.purpose !== 'album' || !photo.angle || !photo.takenOn) return null;
  return { photoId: photo.id, angle: photo.angle, takenOn: photo.takenOn, width: photo.width, height: photo.height, createdAt: photo.createdAt };
}

/** Fotos agrupadas por data, na ordem da lista. */
export function groupByDate(items: readonly AlbumPhoto[]): { date: string; items: AlbumPhoto[] }[] {
  const groups: { date: string; items: AlbumPhoto[] }[] = [];
  for (const item of sortAlbum(items)) {
    const last = groups.at(-1);
    if (last?.date === item.takenOn) last.items.push(item);
    else groups.push({ date: item.takenOn, items: [item] });
  }
  return groups;
}

/** Fotos que podem ser a segunda da comparação: mesmo ângulo, outra foto. */
export const pairsFor = (items: readonly AlbumPhoto[], first: AlbumPhoto) =>
  sortAlbum(items).filter(({ photoId, angle }) => angle === first.angle && photoId !== first.photoId);

/** Ângulos com pelo menos duas fotos: só eles servem para comparar. */
export const comparableAngles = (items: readonly AlbumPhoto[]): Set<Angle> => {
  const count = new Map<Angle, number>();
  for (const { angle } of items) count.set(angle, (count.get(angle) ?? 0) + 1);
  return new Set([...count].filter(([, n]) => n >= 2).map(([angle]) => angle));
};

export type LocalState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; items: AlbumPhoto[] };
/** Última leitura da rota 93. `idle`: sem autorização, nada foi pedido. */
export type RemoteState = 'idle' | 'loading' | 'ok' | AlbumFailure;

export interface AlbumValue {
  client: ApiClient;
  local: LocalState;
  remote: RemoteState;
  allowed: boolean;
  /** Lê o aparelho e a rota 93 de novo. */
  reload: () => void;
  /** Some da lista na hora; restaura se a rota 95 falhar. `null` apaga o álbum inteiro. */
  remove: (ids: readonly string[] | null) => Promise<DeleteAnswer>;
  /** Guarda a foto nova devolvida pela rota 88. */
  added: (photo: AlbumPhoto) => Promise<void>;
  /** Resultado do último apagamento, para o aviso da lista. */
  lastRemoval: 'done' | 'failed' | null;
}

const AlbumContext = createContext<AlbumValue | null>(null);

/** O álbum das telas da pilha. Nulo fora do `AlbumProvider`. */
export const useAlbum = () => useContext(AlbumContext);

/**
 * Estado comum às telas do álbum: a cópia do aparelho, a leitura da rota 93 e o apagamento com volta.
 * Fica no `_layout` da pilha: apagar numa tela tira a foto de todas.
 */
export function AlbumProvider({ client, children }: { client: ApiClient; children?: ReactNode }) {
  const sync = useSync();
  const store = sync?.store ?? null;
  const pack = sync?.pack ?? null;
  const refresh = sync?.refresh;
  const allowed = albumAllowed(pack);
  const [rows, setRows] = useState<LocalState>({ status: 'loading' });
  const [answer, setAnswer] = useState<{ request: object; state: RemoteState } | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [tick, setTick] = useState(0);
  const [fetchTick, setFetchTick] = useState(0);
  const [lastRemoval, setLastRemoval] = useState<AlbumValue['lastRemoval']>(null);
  // Fotos apagadas nesta abertura: uma leitura da rota 93 que saiu antes do apagamento não as traz de volta.
  const [gone] = useState(() => new Set<string>());

  useEffect(() => {
    if (!store) return;
    let alive = true;
    readAlbum(store).then((items) => alive && setRows({ status: 'ready', items }), () => alive && setRows({ status: 'error' }));
    return () => void (alive = false);
  }, [store, pack, tick]);

  // Cada leitura da rota 93 tem um pedido próprio; enquanto a resposta dele não chega, o estado é `loading`.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const request = useMemo(() => ({}), [client, store, allowed, fetchTick, refresh]);
  const remote: RemoteState = !store || !allowed ? 'idle' : answer?.request === request ? answer.state : 'loading';

  useEffect(() => {
    if (!store || !allowed) return;
    let alive = true;
    void fetchAlbum(client).then(async (result) => {
      if (!alive) return;
      if (result.ok) {
        await replaceAlbum(store, result.items.filter(({ photoId }) => !gone.has(photoId))).catch(() => undefined);
        if (!alive) return;
        setAnswer({ request, state: 'ok' });
        setTick((n) => n + 1);
        return;
      }
      setAnswer({ request, state: result.reason });
      if (result.reason === 'consent') void refresh?.(); // o texto mudou ou a autorização caiu em outro lugar: o pacote novo decide
    });
    return () => void (alive = false);
  }, [request, client, store, allowed, refresh, gone]);

  const reload = useCallback(() => {
    setRows({ status: 'loading' });
    setTick((n) => n + 1);
    setFetchTick((n) => n + 1);
  }, []);

  const remove = useCallback(async (ids: readonly string[] | null): Promise<DeleteAnswer> => {
    if (!store) return { ok: false, reason: 'error' };
    const current = rows.status === 'ready' ? rows.items.map(({ photoId }) => photoId) : [];
    const target = ids ?? current;
    setLastRemoval(null);
    setHidden((before) => new Set([...before, ...target])); // some da tela antes da resposta
    const dropped = await dropAlbumPhotos(store, target).catch(() => []);
    const answer = await deleteAlbumPhotos(client, ids);
    if (answer.ok) {
      for (const id of target) gone.add(id); // continuam escondidas: a foto apagada não volta nem por um instante
    } else {
      await restoreRows(store, dropped).catch(() => undefined);
      setHidden((before) => new Set([...before].filter((id) => !target.includes(id))));
    }
    setLastRemoval(answer.ok ? 'done' : 'failed');
    setTick((n) => n + 1);
    return answer;
  }, [client, store, rows, gone]);

  const added = useCallback(async (photo: AlbumPhoto) => {
    if (!store) return;
    await putAlbumPhoto(store, photo);
    setTick((n) => n + 1);
  }, [store]);

  const local = useMemo<LocalState>(
    () => (rows.status === 'ready' ? { status: 'ready', items: rows.items.filter(({ photoId }) => !hidden.has(photoId)) } : rows),
    [rows, hidden],
  );
  const value = useMemo<AlbumValue>(
    () => ({ client, local, remote, allowed, reload, remove, added, lastRemoval }),
    [client, local, remote, allowed, reload, remove, added, lastRemoval],
  );
  return createElement(AlbumContext.Provider, { value }, children);
}

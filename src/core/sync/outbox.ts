import type { LocalStore, OutboxItem } from '@/core/db/local-store';
import type { DeadNote, DeadReason } from './types';

/** Chaves `kv` do envio. Todas as escritas delas acontecem dentro de `store.transaction`. */
export const SYNC_KEYS = {
  owner: 'userId',
  deviceId: 'device.id',
  lastOk: 'sync.lastOk',
  firstFailAt: 'sync.firstFailAt',
  netFails: 'sync.netFails',
  serverFails: 'sync.serverFails',
  nextTryAt: 'sync.nextTryAt',
  deadIndex: 'dead.index',
  dead: (seq: number) => `dead.${seq}`,
  /** Mapa `seq` → respostas `PARENT_MISSING` seguidas. */
  parentMiss: 'sync.parentMiss',
  /** Mapa `seq` → respostas `ENTITY_UNSUPPORTED`. Não conta como tentativa. */
  unsupported: 'sync.unsupported',
  /** Mapa `seq` → ETag do pacote na hora da recusa por falta de autorização. O item espera um pacote novo. */
  consentHeld: 'sync.consentHeld',
  /** Quantas vezes o servidor recusou o id deste registro (`retry_with_new_id`). */
  idSwaps: (id: string) => `sync.idSwaps.${id}`,
  /** Maior `rev` de um registro apagado. Um registro com o mesmo id volta com `rev` maior, nunca com 1. */
  tombstone: (entity: string, id: string) => `tomb.${entity}.${id}`,
  photoDropped: (id: string) => `notice.photoDropped.${id}`,
  photoIndex: 'notice.photoDropped.index',
} as const;

/** Toda a fila pendente. A fila do aluno cabe na memória: o aplicativo guarda no máximo alguns milhares de itens. */
export const ALL = 1_000_000;

/** Itens retidos ficam na fila, mas não entram no lote. 100 retidos no começo não travam o 101º. */
export async function peekSendable(outbox: LocalStore['outbox'], n: number, isHeld: (i: OutboxItem) => boolean): Promise<OutboxItem[]> {
  let limit = n;
  for (;;) {
    const items = await outbox.peek(limit);
    const ok = items.filter((i) => !isHeld(i));
    if (ok.length >= n || items.length < limit) return ok.slice(0, n);
    limit *= 2;
  }
}

async function readList(store: LocalStore, key: string): Promise<string[]> {
  const text = await store.get(key);
  return text === null ? [] : (JSON.parse(text) as string[]);
}

async function writeList(store: LocalStore, key: string, list: string[]) {
  if (list.length === 0) await store.del(key);
  else await store.put(key, JSON.stringify(list));
}

/** Põe o item em "precisa de atenção". Chame dentro de `store.transaction`. A linha local nunca é apagada aqui. */
export async function markDeadNote(store: LocalStore, item: Pick<OutboxItem, 'seq' | 'entity' | 'id'>, reason: DeadReason, at: number) {
  await store.outbox.markDead(item.seq, reason);
  const note: DeadNote = { seq: item.seq, entity: item.entity, id: item.id, reason, at };
  await store.put(SYNC_KEYS.dead(item.seq), JSON.stringify(note));
  const index = await readList(store, SYNC_KEYS.deadIndex);
  if (!index.includes(String(item.seq))) await writeList(store, SYNC_KEYS.deadIndex, [...index, String(item.seq)]);
}

/** Itens em "precisa de atenção", lidos das notas que o motor grava. */
export async function listDead(store: LocalStore): Promise<DeadNote[]> {
  const notes: DeadNote[] = [];
  for (const seq of await readList(store, SYNC_KEYS.deadIndex)) {
    const text = await store.get(SYNC_KEYS.dead(Number(seq)));
    if (text !== null) notes.push(JSON.parse(text) as DeadNote);
  }
  return notes;
}

/** Tira as notas e os itens mortos destes `seq`. Chame dentro de `store.transaction`. */
export async function dropDeadNotes(store: LocalStore, seqs: number[]) {
  if (seqs.length === 0) return;
  await store.outbox.ack(seqs);
  for (const seq of seqs) await store.del(SYNC_KEYS.dead(seq));
  const gone = new Set(seqs.map(String));
  await writeList(store, SYNC_KEYS.deadIndex, (await readList(store, SYNC_KEYS.deadIndex)).filter((seq) => !gone.has(seq)));
}

/** "Descartar": o item sai da fila e da lista. A linha local fica no aparelho (o valor do aluno nunca é apagado). */
export const discardDead = (store: LocalStore, seq: number) => store.transaction(() => dropDeadNotes(store, [seq]));

export type SeqMap<T> = Record<string, T>;

export async function readMap<T>(store: LocalStore, key: string): Promise<SeqMap<T>> {
  const text = await store.get(key);
  return text === null ? {} : (JSON.parse(text) as SeqMap<T>);
}

export async function writeMap<T>(store: LocalStore, key: string, map: SeqMap<T>) {
  if (Object.keys(map).length === 0) await store.del(key);
  else await store.put(key, JSON.stringify(map));
}

const CONTROL_MAPS = [SYNC_KEYS.parentMiss, SYNC_KEYS.unsupported, SYNC_KEYS.consentHeld];

/** Apaga as marcas de controle de itens que saíram da fila. Chame dentro de `store.transaction`. */
export async function forgetItems(store: LocalStore, seqs: number[]) {
  if (seqs.length === 0) return;
  for (const key of CONTROL_MAPS) {
    const map = await readMap<unknown>(store, key);
    for (const seq of seqs) delete map[String(seq)];
    await writeMap(store, key, map);
  }
}

export interface PhotoNotice {
  entity: string;
  id: string;
}

export async function addPhotoNotice(store: LocalStore, notice: PhotoNotice) {
  await store.put(SYNC_KEYS.photoDropped(notice.id), JSON.stringify(notice));
  const index = await readList(store, SYNC_KEYS.photoIndex);
  if (!index.includes(notice.id)) await writeList(store, SYNC_KEYS.photoIndex, [...index, notice.id]);
}

export async function listPhotoNotices(store: LocalStore): Promise<PhotoNotice[]> {
  const notices: PhotoNotice[] = [];
  for (const id of await readList(store, SYNC_KEYS.photoIndex)) {
    const text = await store.get(SYNC_KEYS.photoDropped(id));
    if (text !== null) notices.push(JSON.parse(text) as PhotoNotice);
  }
  return notices;
}

/** "Entendi": o aviso da foto sai. */
export const dismissPhotoNotice = (store: LocalStore, id: string) =>
  store.transaction(async () => {
    await store.del(SYNC_KEYS.photoDropped(id));
    await writeList(store, SYNC_KEYS.photoIndex, (await readList(store, SYNC_KEYS.photoIndex)).filter((one) => one !== id));
  });

export type PendingKind = 'ready' | 'consent' | 'unsupported';

export interface PendingSummary {
  pending: number;
  /** Itens pendentes por entidade. */
  byEntity: Record<string, number>;
  /** Itens que esperam a autorização do aluno. */
  heldByConsent: number;
  /** Itens que esperam a versão nova do servidor. */
  unsupported: number;
  dead: DeadNote[];
  /** Hora da primeira falha desde o último envio completo. Nulo quando não há falha. */
  firstFailAt: number | null;
}

/** Resumo para a tela de pendências e para o contador. Lê só o banco local. */
export async function summarize(store: LocalStore, isHeldByConsent: (i: OutboxItem) => boolean): Promise<PendingSummary> {
  const items = await store.outbox.peek(ALL);
  const byEntity: Record<string, number> = {};
  const unsupportedMap = await readMap<number>(store, SYNC_KEYS.unsupported);
  let unsupported = 0;
  for (const item of items) {
    byEntity[item.entity] = (byEntity[item.entity] ?? 0) + 1;
    if (unsupportedMap[String(item.seq)] !== undefined) unsupported += 1;
  }
  const first = await store.get(SYNC_KEYS.firstFailAt);
  return {
    pending: items.length,
    byEntity,
    heldByConsent: items.filter(isHeldByConsent).length,
    unsupported,
    dead: await listDead(store),
    firstFailAt: first === null ? null : Number(first),
  };
}

/** Sem envio completo há mais de 24 horas: a tela pede "Tentar agora". */
export const STALE_AFTER_MS = 24 * 60 * 60_000;
export const isStale = (summary: Pick<PendingSummary, 'firstFailAt' | 'pending'>, now: number) =>
  summary.pending > 0 && summary.firstFailAt !== null && now - summary.firstFailAt > STALE_AFTER_MS;

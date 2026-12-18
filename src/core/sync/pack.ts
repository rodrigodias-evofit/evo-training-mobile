import type { LocalStore, OutboxItem } from '@/core/db/local-store';
import { ALL, dropDeadNotes, forgetItems, listDead, SYNC_KEYS } from './outbox';
import type { ConsentKind, OfflinePack, PackApi } from './types';

/** Chaves `kv` do pacote sem internet (rota 63). */
export const PACK_KEYS = { pack: 'pack', etag: 'pack.etag', fetchedAt: 'pack.fetchedAt' } as const;

/**
 * Entidades guardadas no aparelho que dependem de uma autorização (L-49, L-55).
 * As histórias 023 a 026 acrescentam as próprias entidades a este mapa.
 */
export const CONSENT_LOCAL_DATA: Readonly<Partial<Record<ConsentKind, readonly string[]>>> = {
  health: ['pain_alert'],
  health_diary: ['meal', 'measurement'], // HIST-ET-023 e HIST-ET-025
  album: ['album_photo'], // HIST-ET-026: só a cópia dos metadados do álbum; a imagem nunca fica no aparelho
};

/** Autorização de que a entidade depende; nulo quando ela não depende de nenhuma. */
export function consentKindOf(entity: string): ConsentKind | null {
  for (const [kind, entities] of Object.entries(CONSENT_LOCAL_DATA)) if (entities?.includes(entity)) return kind as ConsentKind;
  return null;
}

/** Lê o pacote só do banco local. Nunca espera a rede. */
export async function loadPack(store: LocalStore): Promise<OfflinePack | null> {
  const text = await store.get(PACK_KEYS.pack);
  return text === null ? null : (JSON.parse(text) as OfflinePack);
}

/** Item retido: a entidade depende de uma autorização que o pacote guardado não mostra como `granted`. */
export function heldByPack(pack: OfflinePack | null) {
  return (item: Pick<OutboxItem, 'entity'>) => {
    const kind = consentKindOf(item.entity);
    return kind !== null && pack?.consents[kind] !== 'granted';
  };
}

export type RefreshOutcome = 'updated' | 'unchanged' | 'offline' | 'relogin' | 'error';

/**
 * Baixa o pacote com `If-None-Match`. Em 200 troca o pacote inteiro (nunca mescla) e aplica a limpeza por autorização.
 * `isCurrentUser` confere, dentro da transação, se o banco aberto ainda é o do aluno que pediu.
 */
export async function refreshPack(api: PackApi, store: LocalStore, now: () => number = Date.now, isCurrentUser: () => boolean = () => true): Promise<RefreshOutcome> {
  const etag = await store.get(PACK_KEYS.etag);
  const answer = await api.getPack(etag);
  if (answer.status === 'network') return 'offline';
  if (answer.status === 401) return 'relogin';
  if (answer.status === 'error') return 'error';
  return store.transaction(async () => {
    if (!isCurrentUser()) return 'error';
    await store.put(PACK_KEYS.fetchedAt, new Date(now()).toISOString());
    if (answer.status === 304) return 'unchanged';
    await store.put(PACK_KEYS.pack, JSON.stringify(answer.pack));
    // HIST-ET-023 (L-113): a recusa por autorização prende o item até chegar um pacote novo. Pacote novo chegou: as marcas saem.
    // Comparar só o ETag falha quando a autorização vai e volta (granted, stale, granted): o conteúdo, e o ETag, ficam iguais.
    // O pacote ainda decide sozinho (`heldByPack`): sem `granted`, o item continua retido.
    await store.del(SYNC_KEYS.consentHeld);
    if (answer.etag === null) await store.del(PACK_KEYS.etag);
    else await store.put(PACK_KEYS.etag, answer.etag);
    await cleanRevoked(store, answer.pack);
    return 'updated';
  });
}

/**
 * Limpeza por autorização (L-49). Só `revoked` apaga: as linhas locais, os itens pendentes e as notas de "precisa de atenção".
 * `stale`, `declined` e `none` não apagam nada (L-55): os itens ficam retidos. Chame dentro de `store.transaction`.
 */
async function cleanRevoked(store: LocalStore, pack: OfflinePack) {
  for (const [kind, entities] of Object.entries(CONSENT_LOCAL_DATA)) {
    if (!entities || pack.consents[kind as ConsentKind] !== 'revoked') continue;
    const gone = new Set(entities);
    for (const entity of entities) for (const row of await store.getRows(entity)) await store.delRow(entity, row.id);
    const pending = (await store.outbox.peek(ALL)).filter((item) => gone.has(item.entity));
    await store.outbox.ack(pending.map(({ seq }) => seq));
    await forgetItems(store, pending.map(({ seq }) => seq));
    await dropDeadNotes(store, (await listDead(store)).filter((note) => gone.has(note.entity)).map(({ seq }) => seq));
  }
}

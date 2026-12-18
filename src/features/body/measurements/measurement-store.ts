import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { read } from '@/core/api/http';
import type { LocalStore, OutboxItem } from '@/core/db/local-store';
import { ALL, listDead, readMap, SYNC_KEYS } from '@/core/sync/outbox';
import { heldByPack } from '@/core/sync/pack';
import type { DeadNote, OfflinePack } from '@/core/sync/types';
import type { MeasurementDto, SeriesItem } from './series';

/**
 * Medidas guardadas no aparelho (entidade `measurement`, HIST-ET-025). A linha local guarda o `data` da sincronização e,
 * quando veio do servidor, a hora em que o servidor a gravou. Nenhum valor daqui vai para registro, console ou telemetria.
 */
export const MEASUREMENT = 'measurement';
export type MeasurementData = components['schemas']['SyncMeasurementData'];

export interface StoredMeasurement extends MeasurementData {
  /** Só a medida lida da rota 92 traz a hora do servidor. A gravada no aparelho usa a hora do próprio id (UUID v7). */
  createdAt?: string;
}
export interface LocalMeasurement extends MeasurementData {
  id: string;
  rev: number;
  createdAt: string;
}

/** Só `granted` mostra e grava medida. `stale`, `revoked`, `declined` e `none` não (L-41, L-55). */
export const measurementsAllowed = (pack: Pick<OfflinePack, 'consents'> | null) => pack?.consents.health_diary === 'granted';

/** Fuso da equipe, do pacote. Sem pacote, o de Brasília (RNF-7). */
export const timezoneOf = (pack: Pick<OfflinePack, 'team'> | null) => pack?.team.timezone || 'America/Sao_Paulo';

/** Dia (AAAA-MM-DD) de um instante no fuso da equipe. */
export const dayOf = (ms: number, tz: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

/** A hora gravada nos 48 primeiros bits do UUID v7. Id de outro formato vale a hora zero. */
export function idTime(id: string): string {
  const ms = Number.parseInt(id.replace(/-/g, '').slice(0, 12), 16);
  return new Date(Number.isFinite(ms) ? ms : 0).toISOString();
}

/** Só os campos da entidade `measurement` (o servidor recusa campo a mais). */
export const syncDataOf = (m: MeasurementData): MeasurementData => ({
  measuredOn: m.measuredOn, weightKg: m.weightKg, waistCm: m.waistCm, hipCm: m.hipCm, chestCm: m.chestCm, armCm: m.armCm, thighCm: m.thighCm,
});

/** Todas as medidas do aparelho, da mais recente para a mais antiga. */
export async function readMeasurements(store: LocalStore): Promise<LocalMeasurement[]> {
  const rows = await store.getRows<StoredMeasurement>(MEASUREMENT);
  return rows
    .map(({ id, rev, data }) => ({ ...syncDataOf(data), id, rev, createdAt: data.createdAt ?? idTime(id) }))
    .sort((a, b) => b.measuredOn.localeCompare(a.measuredOn) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

/** A linha local vista pela série (`seriesFor`). */
export const asSeriesItem = (m: LocalMeasurement): SeriesItem => m;

/**
 * Guarda as medidas lidas da rota 92. Só troca a linha que não tem item na fila e quando a `rev` do servidor é maior.
 * Um registro apagado no aparelho (lápide com `rev` igual ou maior) não volta.
 */
export async function mergeServerMeasurements(store: LocalStore, items: readonly MeasurementDto[]): Promise<number> {
  return store.transaction(async () => {
    const queued = new Set((await store.outbox.peek(ALL)).filter((item) => item.entity === MEASUREMENT).map(({ id }) => id));
    const rows = new Map((await store.getRows<StoredMeasurement>(MEASUREMENT)).map((row) => [row.id, row]));
    let changed = 0;
    for (const item of items) {
      if (queued.has(item.id)) continue;
      const local = rows.get(item.id);
      if (local && local.rev >= item.rev) continue;
      const tomb = await store.get(SYNC_KEYS.tombstone(MEASUREMENT, item.id));
      if (tomb !== null && Number(tomb) >= item.rev) continue;
      const data: StoredMeasurement = { ...syncDataOf(item), createdAt: item.createdAt };
      await store.putRow(MEASUREMENT, item.id, item.rev, data);
      changed += 1;
    }
    return changed;
  });
}

export type ServerMeasurements = { ok: true; items: MeasurementDto[] } | { ok: false; reason: 'offline' | 'consent' | 'forbidden' | 'error' };

/** Página de 100 da rota 92. O limite de páginas só protege contra um cursor que não termina. */
export const PAGE_LIMIT = 100;
const MAX_PAGES = 100;

/** Rota 92 do próprio aluno, todas as páginas. Serve de cópia em aparelho novo. */
export async function fetchServerMeasurements(client: ApiClient): Promise<ServerMeasurements> {
  const items: MeasurementDto[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const answer = await read(() =>
      client.GET('/v1/athletes/{athleteId}/measurements', { params: { path: { athleteId: 'me' }, query: { limit: PAGE_LIMIT, ...(cursor ? { cursor } : {}) } } }));
    if (answer.status === 'network') return { ok: false, reason: 'offline' };
    if (answer.status === 'foreign') return { ok: false, reason: 'error' };
    if (answer.status === 403) return { ok: false, reason: answer.code === 'CONSENT_REQUIRED' ? 'consent' : 'forbidden' };
    const data = answer.data as { items?: MeasurementDto[]; nextCursor?: string | null } | undefined;
    if (answer.status !== 200 || !Array.isArray(data?.items)) return { ok: false, reason: 'error' };
    items.push(...data.items);
    if (!data.nextCursor || data.nextCursor === cursor) return { ok: true, items };
    cursor = data.nextCursor;
  }
  return { ok: true, items };
}

export interface MeasurementAttention {
  /** Medidas retidas por falta da autorização (pacote sem `granted` ou recusa do servidor). */
  consentHeld: number;
  /** Medidas em "precisa de atenção". */
  dead: DeadNote[];
}

/** O que a tela de evolução precisa avisar. Lê só o aparelho. */
export async function measurementAttention(store: LocalStore, pack: OfflinePack | null): Promise<MeasurementAttention> {
  const queued = (await store.outbox.peek(ALL)).filter((item) => item.entity === MEASUREMENT);
  const held = heldByPack(pack);
  const refused = await readMap<string | null>(store, SYNC_KEYS.consentHeld);
  const isHeld = (item: OutboxItem) => held(item) || refused[String(item.seq)] !== undefined;
  return {
    consentHeld: queued.filter(isHeld).length,
    dead: (await listDead(store)).filter((note) => note.entity === MEASUREMENT),
  };
}

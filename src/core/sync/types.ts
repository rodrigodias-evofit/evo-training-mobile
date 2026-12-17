import type { components } from '@/api/schema';

type Schemas = components['schemas'];

/** Uma operação do lote. Igual ao `SyncOp` do contrato (rota 64). */
export type SyncOp = Schemas['SyncOp'];
/** Resultado de uma operação. Cada item traz `action`, e o aparelho obedece a ela (L-109). */
export type SyncItemResult = Schemas['SyncItemResult'];
export type SyncAction = SyncItemResult['action'];
export type SyncRejectCode = Schemas['SyncRejected']['code'];

/** Resposta da rota 64, já traduzida. `bad-request` é o 400 (corpo fora do formato); `server` é o 5xx. */
export type BatchAnswer =
  | { status: 200; results: SyncItemResult[] }
  | { status: 'network' }
  | { status: 401 }
  | { status: 403 }
  | { status: 413 }
  | { status: 422 }
  | { status: 429; retryAfterSec: number }
  | { status: 'bad-request' }
  | { status: 'server' };

export interface SyncApi {
  postBatch(body: { deviceId: string; ops: SyncOp[] }): Promise<BatchAnswer>;
}

export type OfflinePack = Schemas['OfflinePack'];
export type ConsentKind = keyof Schemas['OfflinePackConsents'];
export type RecentSession = Schemas['OfflinePackSession'];
export type RecentSet = Schemas['OfflinePackSet'];

export type PackAnswer =
  | { status: 200; etag: string | null; pack: OfflinePack }
  | { status: 304 }
  | { status: 'network' }
  | { status: 401 }
  | { status: 'error' };

export interface PackApi {
  getPack(etag: string | null): Promise<PackAnswer>;
}

/** Dados de cada entidade, como o contrato pede em `x-entity-data`. */
export type SessionData = Schemas['SyncSessionData'];
export type SetData = Schemas['SyncSetData'];
export type PainAlertData = Schemas['SyncPainAlertData'];

/** Entidades filhas de uma sessão: o campo `sessionId` aponta para ela. */
export const CHILDREN_OF: Readonly<Record<string, readonly string[]>> = { session: ['set', 'pain_alert'] };

/**
 * Motivos de "precisa de atenção". Os códigos da API ficam iguais; os do aparelho são estes:
 * `servidor` (o servidor falha sempre com o item), `formato` (400 com o item sozinho), `grande demais` (413 com o item sozinho),
 * `id` (o servidor recusou o id mais de 3 vezes).
 */
export type DeadReason = SyncRejectCode | 'servidor' | 'formato' | 'grande demais' | 'id' | 'PARENT_MISSING';

export interface DeadNote {
  seq: number;
  entity: string;
  id: string;
  reason: DeadReason;
  at: number;
}

export type EngineState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'offline'; nextTryAt: number }
  | { kind: 'needs-relogin' };

export interface FlushOutcome {
  sent: number;
  acked: number;
  dead: number;
  reason?: 'backoff' | 'offline' | 'relogin' | 'done';
}

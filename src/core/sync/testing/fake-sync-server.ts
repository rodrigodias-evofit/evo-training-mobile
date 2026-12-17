import type { BatchAnswer, SyncApi, SyncItemResult, SyncOp, SyncRejectCode } from '../types';

/** Só para teste: um servidor da rota 64 que segue as regras do contrato (id e rev, ação por código). */
type Scripted = Exclude<BatchAnswer, { status: 200 }> | { status: 'server-after-apply' } | { status: 'network-after-apply' };

const ACTION: Record<SyncRejectCode, Extract<SyncItemResult, { result: 'rejected' }>['action']> = {
  PARENT_MISSING: 'retry',
  ENTITY_UNSUPPORTED: 'retry_after_update',
  CONSENT_REQUIRED: 'retry_after_consent',
  ID_CONFLICT: 'retry_with_new_id',
  VALIDATION: 'give_up',
  PERMISSION: 'give_up',
  DUPLICATE_RESULT: 'give_up',
};

export interface StoredRecord {
  entity: string;
  id: string;
  rev: number;
  deleted: boolean;
  data: unknown;
}

export class FakeSyncServer implements SyncApi {
  readonly records = new Map<string, StoredRecord>();
  /** Quantas vezes cada (entity, id, rev) foi aplicado. Mais de 1 é duplicata. */
  readonly applied = new Map<string, number>();
  readonly batches: SyncOp[][] = [];
  /** Respostas forçadas, na ordem. Cada uma vale para um lote. */
  readonly script: Scripted[] = [];
  /** Lote com algum destes ids responde 500 sem aplicar nada. */
  readonly poison = new Set<string>();
  /** Lote com algum destes ids responde 400 sem aplicar nada. */
  readonly badFormat = new Set<string>();
  /** Lote com algum destes ids responde 413 sem aplicar nada. */
  readonly tooLarge = new Set<string>();
  /** Recusa fixa por id. */
  readonly reject = new Map<string, SyncRejectCode>();
  /** Quantas vezes ainda responder ID_CONFLICT para o id. */
  readonly idConflicts = new Map<string, number>();
  readonly unsupported = new Set<string>();
  /** Resultado extra para trocar `id` ou omitir: o teste mexe na resposta antes de ela sair. */
  tamper: ((results: SyncItemResult[]) => SyncItemResult[]) | null = null;
  maxOps = 100;
  health: 'granted' | 'declined' | 'revoked' | 'none' | 'stale' = 'granted';
  inFlight = 0;
  maxInFlight = 0;

  async postBatch({ ops }: { deviceId: string; ops: SyncOp[] }): Promise<BatchAnswer> {
    this.inFlight += 1;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    try {
      await Promise.resolve();
      // Trava do teste: um motor que reenvia o mesmo lote para sempre falha aqui, em vez de esgotar a memória.
      if (this.batches.length >= 2_000) throw new Error('FAKE_SERVER_LOOP');
      this.batches.push(ops);
      const forced = this.script.shift();
      if (forced && forced.status !== 'server-after-apply' && forced.status !== 'network-after-apply') return forced;
      if (ops.length > this.maxOps || ops.some((op) => this.tooLarge.has(op.id))) return { status: 413 };
      if (ops.some((op) => this.badFormat.has(op.id))) return { status: 'bad-request' };
      if (ops.some((op) => this.poison.has(op.id))) return { status: 'server' };
      const results = [...ops].sort((a, b) => a.seq - b.seq).map((op) => this.apply(op));
      if (forced?.status === 'server-after-apply') return { status: 'server' };
      if (forced?.status === 'network-after-apply') return { status: 'network' };
      return { status: 200, results: this.tamper ? this.tamper(results) : results };
    } finally {
      this.inFlight -= 1;
    }
  }

  private apply(op: SyncOp): SyncItemResult {
    const head = { seq: op.seq, entity: op.entity, id: op.id };
    const rejected = (code: SyncRejectCode): SyncItemResult => ({ ...head, result: 'rejected', code, action: ACTION[code] });
    const fixed = this.reject.get(op.id);
    if (fixed) return rejected(fixed);
    if (this.unsupported.has(op.entity)) return rejected('ENTITY_UNSUPPORTED');
    const conflicts = this.idConflicts.get(op.id) ?? 0;
    if (conflicts > 0) {
      this.idConflicts.set(op.id, conflicts - 1);
      return rejected('ID_CONFLICT');
    }
    if (op.entity === 'pain_alert' && this.health !== 'granted') return rejected('CONSENT_REQUIRED');
    if (op.entity === 'set' || op.entity === 'pain_alert') {
      const parent = this.records.get(`session:${(op.data as { sessionId: string }).sessionId}`);
      if (!parent || parent.deleted) return rejected('PARENT_MISSING');
    }
    const key = `${op.entity}:${op.id}`;
    const stored = this.records.get(key);
    if (stored && stored.rev === op.rev) return { ...head, result: 'duplicate', action: 'remove', serverRev: stored.rev };
    if (stored && stored.rev > op.rev) return { ...head, result: 'stale', action: 'remove', serverRev: stored.rev };
    this.records.set(key, { entity: op.entity, id: op.id, rev: op.rev, deleted: op.deleted, data: op.data });
    const revKey = `${key}:${op.rev}`;
    this.applied.set(revKey, (this.applied.get(revKey) ?? 0) + 1);
    return { ...head, result: 'applied', action: 'remove', serverRev: op.rev };
  }

  /** Registros por entidade, sem os apagados. */
  live(entity: string): StoredRecord[] {
    return [...this.records.values()].filter((record) => record.entity === entity && !record.deleted);
  }

  /** Quantas aplicações repetidas houve. Precisa ser 0. */
  duplicatesApplied(): number {
    return [...this.applied.values()].reduce((sum, n) => sum + Math.max(0, n - 1), 0);
  }

  opsWith(id: string): number {
    return this.batches.flat().filter((op) => op.id === id).length;
  }
}

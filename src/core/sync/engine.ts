import type { LocalStore, OutboxItem } from '@/core/db/local-store';
import { nextDelayMs } from './backoff';
import {
  addPhotoNotice, ALL, forgetItems, markDeadNote, peekSendable, readMap, SYNC_KEYS, writeMap,
} from './outbox';
import { heldByPack, loadPack, PACK_KEYS } from './pack';
import { CHILDREN_OF, type DeadReason, type EngineState, type FlushOutcome, type SyncApi, type SyncItemResult, type SyncOp } from './types';

/** Limites do lote (rota 64: até 100 operações e 524 288 bytes; o aparelho para em 450 000 para sobrar folga). */
export const BATCH_MAX_OPS = 100;
export const BATCH_MAX_BYTES = 450_000;
/** Respostas `retry` (PARENT_MISSING) seguidas antes de "precisa de atenção". */
export const PARENT_MISS_LIMIT = 10;
/** Trocas de id por registro (`retry_with_new_id`) antes de "precisa de atenção". */
export const ID_SWAP_LIMIT = 3;
/** Falhas 5xx seguidas antes de dividir o lote. */
export const SERVER_FAILS_BEFORE_SPLIT = 3;
/** O campo que liga um filho ao pai (`set` e `pain_alert` apontam para a `session`). */
const PARENT_FIELD = 'sessionId';

export interface EngineDeps {
  store: LocalStore;
  api: SyncApi;
  now: () => number;
  newId: () => string;
  deviceId: string;
  /** Usuário da sessão atual; nulo sem sessão. A fila só sai com o dono dela. */
  sessionUserId: () => string | null;
  /** Baixa o pacote de novo. O motor chama só depois de uma recusa por falta de autorização. */
  refreshPack?: () => Promise<unknown>;
  rnd?: () => number;
}

interface Payload {
  deleted: boolean;
  data: unknown;
}

const parse = (item: Pick<OutboxItem, 'payload'>) => JSON.parse(item.payload) as Payload;
const parentOf = (data: unknown): string | null => {
  const value = data && typeof data === 'object' ? (data as Record<string, unknown>)[PARENT_FIELD] : undefined;
  return typeof value === 'string' ? value : null;
};
const toOp = (item: OutboxItem): SyncOp => {
  const { deleted, data } = parse(item);
  return { seq: item.seq, entity: item.entity, id: item.id, rev: item.rev, deleted, data };
};
const half = (n: number) => Math.max(1, Math.ceil(n / 2));

/**
 * Motor de envio. Grava tudo no banco local antes de qualquer rede e manda a fila em lotes, um lote por vez.
 * Regras que protegem o aluno:
 * - Um registro nunca é apagado do aparelho por resposta do servidor (L-109). Ele sai só da fila.
 * - Um item sai da fila só com `action: remove` para o mesmo (seq, entity, id). Sem resultado, ele fica.
 * - Toda escrita local fica dentro de `store.transaction`; a chamada de rede, sempre fora.
 */
export class SyncEngine {
  private running: Promise<FlushOutcome> | null = null;
  /** Todo temporizador do motor entra aqui; `stop` os limpa. */
  readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private cancelled = false;
  private state: EngineState = { kind: 'idle' };
  private nextTryAt = 0;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly d: EngineDeps) {}

  getState = () => this.state;

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Agenda um trabalho que `stop` cancela. */
  schedule(fn: () => void, ms: number) {
    if (this.cancelled) return;
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      fn();
    }, ms);
    this.timers.add(timer);
  }

  /**
   * Grava a linha local e o item da fila na mesma transação. Nunca usa rede.
   * Um registro tem no máximo um item pendente: o item antigo do mesmo (entity, id) sai e um novo entra com a `rev` nova.
   * Quando o registro mesclado é pai (sessão), os filhos pendentes voltam para depois dele, na ordem original.
   */
  async record(entity: string, id: string, data: unknown, deleted = false): Promise<number> {
    const { store } = this.d;
    const seq = await store.transaction(async () => {
      // Rev 0 é uma sessão apenas local. Enfileire uma única vez, antes da primeira série
      // ou do primeiro alerta de dor, na mesma transação que grava esse registro.
      const sessionId = !deleted && CHILDREN_OF.session?.includes(entity) ? parentOf(data) : null;
      if (sessionId) {
        const draft = (await store.getRows('session')).find((row) => row.id === sessionId && row.rev === 0);
        if (draft) {
          await store.putRow('session', sessionId, 1, draft.data);
          await store.outbox.push({
            entity: 'session', id: sessionId, rev: 1,
            payload: JSON.stringify({ deleted: false, data: draft.data } satisfies Payload),
          });
        }
      }
      const current = (await store.getRows<unknown>(entity)).find((row) => row.id === id);
      const tomb = await store.get(SYNC_KEYS.tombstone(entity, id));
      const rev = Math.max(current?.rev ?? 0, tomb === null ? 0 : Number(tomb)) + 1;
      if (deleted) {
        await store.delRow(entity, id);
        await store.put(SYNC_KEYS.tombstone(entity, id), String(rev));
      } else {
        await store.putRow(entity, id, rev, data);
      }
      const pending = await store.outbox.peek(ALL);
      const same = pending.filter((item) => item.entity === entity && item.id === id).map(({ seq: one }) => one);
      await store.outbox.ack(same);
      await forgetItems(store, same);
      const pushed = await store.outbox.push({ entity, id, rev, payload: JSON.stringify({ deleted, data } satisfies Payload) });
      if (same.length > 0) await this.moveChildrenAfter(entity, id, pending);
      return pushed;
    });
    this.emit();
    return seq;
  }

  /** Só um envio por vez: chamadas ao mesmo tempo recebem o mesmo resultado. `force` ignora a espera ("Tentar agora"). */
  flush(opts: { force?: boolean } = {}): Promise<FlushOutcome> {
    return (this.running ??= this.run(opts, false).finally(() => {
      this.running = null;
      this.emit();
    }));
  }

  /** Uma última tentativa antes da saída da conta. Ignora `stop`, mas respeita o dono da fila. */
  flushOnce(opts: { force?: boolean } = {}): Promise<FlushOutcome> {
    return (this.running ??= this.run(opts, true).finally(() => {
      this.running = null;
      this.emit();
    }));
  }

  /** Saída da conta: cancela os temporizadores, impede envios novos e espera o envio em curso terminar. */
  async stop(): Promise<void> {
    this.cancelled = true;
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    if (this.running) await this.running.catch(() => undefined);
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }

  private setState(state: EngineState) {
    this.state = state;
    this.emit();
  }

  private async run({ force = false }: { force?: boolean }, ignoreCancel: boolean): Promise<FlushOutcome> {
    const { store, api, now } = this.d;
    const out: FlushOutcome = { sent: 0, acked: 0, dead: 0 };
    const stopped = () => !ignoreCancel && this.cancelled;
    if (stopped()) return { ...out, reason: 'done' };
    const me = this.d.sessionUserId();
    if (me === null || (await store.get(SYNC_KEYS.owner)) !== me) return { ...out, reason: 'relogin' };
    if (this.state.kind === 'needs-relogin') return { ...out, reason: 'relogin' };
    if (!force && now() < this.nextTryAt) return { ...out, reason: 'backoff' };

    const pack = await loadPack(store);
    const packHeld = heldByPack(pack);
    const etag = await store.get(PACK_KEYS.etag);
    const consentHeld = await readMap<string | null>(store, SYNC_KEYS.consentHeld);
    const done = new Set<number>(); // itens com resposta neste ciclo que continuam na fila: voltam só no próximo ciclo
    const blockedParents = new Set<string>();
    const isHeld = (item: OutboxItem) => {
      if (done.has(item.seq) || packHeld(item)) return true;
      const mark = consentHeld[String(item.seq)];
      if (mark !== undefined && mark === etag) return true;
      const parent = parentOf(parse(item).data);
      return parent !== null && blockedParents.has(parent);
    };

    let limit = BATCH_MAX_OPS;
    let serverFails = Number((await store.get(SYNC_KEYS.serverFails)) ?? 0);
    let bisect = serverFails >= SERVER_FAILS_BEFORE_SPLIT;
    let sawOk = false;
    const suspects: OutboxItem[] = [];
    const singleFails = new Map<number, number>();
    let wantRefresh = false;

    const markDead = (items: Pick<OutboxItem, 'seq' | 'entity' | 'id'>[], reason: DeadReason) =>
      store.transaction(async () => {
        for (const item of items) await markDeadNote(store, item, reason, now());
        out.dead += items.length;
      });
    const noteFailure = (key: string) =>
      store.transaction(async () => {
        if ((await store.get(SYNC_KEYS.firstFailAt)) === null) await store.put(SYNC_KEYS.firstFailAt, String(now()));
        const count = Number((await store.get(key)) ?? 0) + 1;
        await store.put(key, String(count));
        return count;
      });
    const waitAndLeave = (delayMs: number, reason: FlushOutcome['reason']) => {
      this.nextTryAt = now() + delayMs;
      this.setState({ kind: 'offline', nextTryAt: this.nextTryAt });
      return { ...out, reason };
    };

    this.setState({ kind: 'sending' });
    for (;;) {
      if (stopped()) {
        this.setState({ kind: 'idle' });
        return { ...out, reason: 'done' };
      }
      const batch = fitBytes(await peekSendable(store.outbox, limit, isHeld));
      if (batch.length === 0) break;
      const ops = batch.map(toOp);
      const answer = await api.postBatch({ deviceId: this.d.deviceId, ops });
      out.sent += ops.length;

      switch (answer.status) {
        case 'network': {
          const fails = await noteFailure(SYNC_KEYS.netFails);
          return waitAndLeave(nextDelayMs(fails - 1, this.d.rnd), 'offline');
        }
        case 403:
          return waitAndLeave(nextDelayMs(4, this.d.rnd), 'backoff');
        case 401:
          this.setState({ kind: 'needs-relogin' });
          return { ...out, reason: 'relogin' };
        case 429:
          return waitAndLeave(Math.max(1, answer.retryAfterSec) * 1000, 'backoff');
        case 422:
          // Lote vazio. O motor nunca manda lote vazio; se acontecer, ele para e tenta no próximo ciclo.
          return waitAndLeave(nextDelayMs(0, this.d.rnd), 'backoff');
        case 413:
        case 'bad-request': {
          // Nada foi aplicado. O lote cai pela metade até isolar o item, que vai para "precisa de atenção".
          const [only] = batch;
          if (batch.length === 1 && only) {
            await markDead([only], answer.status === 413 ? 'grande demais' : 'formato');
            limit = BATCH_MAX_OPS;
          } else limit = half(batch.length);
          continue;
        }
        case 'server': {
          if (!bisect) {
            serverFails = await noteFailure(SYNC_KEYS.serverFails);
            if (serverFails < SERVER_FAILS_BEFORE_SPLIT) return waitAndLeave(nextDelayMs(serverFails - 1, this.d.rnd), 'backoff');
            bisect = true;
          }
          const [only] = batch;
          if (batch.length > 1 || !only) {
            limit = half(batch.length);
            continue;
          }
          // Um item sozinho. Ele só vai para "precisa de atenção" quando o servidor já provou que funciona com outros itens.
          const fails = (singleFails.get(only.seq) ?? 0) + 1;
          singleFails.set(only.seq, fails);
          if (sawOk && fails >= 2) {
            await markDead([only], 'servidor');
            limit = BATCH_MAX_OPS;
          } else if (!sawOk) {
            suspects.push(only);
            done.add(only.seq);
            // Dois itens seguidos falham sozinhos e nenhum lote passou: o servidor está fora do ar. Nada vai para "precisa de atenção".
            if (suspects.length >= 2) return waitAndLeave(nextDelayMs(serverFails - 1, this.d.rnd), 'backoff');
          }
          continue;
        }
        case 200: {
          sawOk = true;
          // O servidor responde: os suspeitos voltam ao ciclo. Se um deles falhar sozinho de novo, ele é o defeito.
          for (const { seq } of suspects.splice(0)) done.delete(seq);
          const outcome = await this.apply(ops, answer.results, { done, blockedParents, consentHeld, etag, pack: packHeld });
          out.acked += outcome.acked;
          out.dead += outcome.dead;
          wantRefresh ||= outcome.wantRefresh;
          await store.transaction(async () => {
            await store.del(SYNC_KEYS.netFails);
            if (!bisect) await store.del(SYNC_KEYS.serverFails);
          });
          if (!bisect) serverFails = 0;
          this.emit();
          continue;
        }
      }
    }

    if (wantRefresh && this.d.refreshPack) await this.d.refreshPack().catch(() => undefined);
    if (suspects.length > 0) return waitAndLeave(nextDelayMs(serverFails - 1, this.d.rnd), 'backoff');
    await store.transaction(async () => {
      await store.put(SYNC_KEYS.lastOk, String(now()));
      await store.del(SYNC_KEYS.firstFailAt);
      await store.del(SYNC_KEYS.netFails);
      await store.del(SYNC_KEYS.serverFails);
    });
    this.nextTryAt = 0;
    this.setState({ kind: 'idle' });
    return { ...out, reason: 'done' };
  }

  /** Aplica a resposta 200. Cada resultado vale só para a operação com o mesmo (seq, entity, id). */
  private apply(
    ops: SyncOp[],
    results: SyncItemResult[],
    ctx: { done: Set<number>; blockedParents: Set<string>; consentHeld: Record<string, string | null>; etag: string | null; pack: (i: Pick<OutboxItem, 'entity'>) => boolean },
  ) {
    const { store, now } = this.d;
    return store.transaction(async () => {
      let acked = 0;
      let dead = 0;
      let wantRefresh = false;
      const live = new Map((await store.outbox.peek(ALL)).map((item) => [item.seq, item]));
      const parentMiss = await readMap<number>(store, SYNC_KEYS.parentMiss);
      const unsupported = await readMap<number>(store, SYNC_KEYS.unsupported);
      const { consentHeld } = ctx;
      const removed: number[] = [];

      for (const op of ops) {
        const result = results.find((one) => one.seq === op.seq && one.entity === op.entity && one.id === op.id);
        const item = live.get(op.seq);
        // Sem resultado, ou o item mudou enquanto o lote viajava (o aluno gravou de novo): o item fica na fila.
        if (!result || !item || item.id !== op.id || item.rev !== op.rev) continue;
        const key = String(op.seq);
        switch (result.action) {
          case 'remove': {
            await store.outbox.ack([op.seq]);
            live.delete(op.seq);
            removed.push(op.seq);
            acked += 1;
            if (result.result === 'applied' && result.photoDropped) await addPhotoNotice(store, { entity: op.entity, id: op.id });
            break;
          }
          case 'retry': {
            const count = (parentMiss[key] ?? 0) + 1;
            if (count >= PARENT_MISS_LIMIT) {
              await markDeadNote(store, op, 'PARENT_MISSING', now());
              delete parentMiss[key];
              dead += 1;
            } else parentMiss[key] = count;
            ctx.done.add(op.seq);
            const parent = parentOf(op.data);
            if (parent !== null) ctx.blockedParents.add(parent);
            break;
          }
          case 'retry_after_update':
            unsupported[key] = (unsupported[key] ?? 0) + 1;
            ctx.done.add(op.seq);
            break;
          case 'retry_after_consent':
            consentHeld[key] = ctx.etag;
            // O pacote guardado ainda dizia "concedida": a autorização mudou em outro lugar. Baixa o pacote uma vez.
            if (!ctx.pack(op)) wantRefresh = true;
            break;
          case 'retry_with_new_id': {
            const outcome = await this.swapId(item, live);
            for (const seq of outcome.removed) live.delete(seq);
            removed.push(...outcome.removed);
            dead += outcome.dead;
            break;
          }
          case 'give_up':
            // Recusa definitiva: o item vai para "precisa de atenção" e a linha local fica, com o valor do aluno.
            await markDeadNote(store, op, result.result === 'rejected' ? result.code : 'VALIDATION', now());
            dead += 1;
            break;
          default:
            // Ação que esta versão não conhece: o item fica na fila, sem contar tentativa.
            ctx.done.add(op.seq);
        }
      }
      // Item que continua na fila depois desta resposta (sem resultado, retido ou para tentar de novo) só volta no próximo ciclo.
      for (const op of ops) if (live.has(op.seq)) ctx.done.add(op.seq);
      for (const seq of removed) {
        delete parentMiss[String(seq)];
        delete unsupported[String(seq)];
        delete consentHeld[String(seq)];
      }
      await writeMap(store, SYNC_KEYS.parentMiss, parentMiss);
      await writeMap(store, SYNC_KEYS.unsupported, unsupported);
      await writeMap(store, SYNC_KEYS.consentHeld, consentHeld);
      return { acked, dead, wantRefresh };
    });
  }

  /**
   * `retry_with_new_id`: o id é de outro registro. O registro ganha id novo, e os filhos passam a apontar para ele.
   * Nada é perdido: a linha local muda de id e os filhos sobem de `rev`. Chame dentro de `store.transaction`.
   */
  private async swapId(item: OutboxItem, live: Map<number, OutboxItem>): Promise<{ removed: number[]; dead: number }> {
    const { store } = this.d;
    const swaps = Number((await store.get(SYNC_KEYS.idSwaps(item.id))) ?? 0);
    if (swaps >= ID_SWAP_LIMIT) {
      await markDeadNote(store, item, 'id', this.d.now());
      return { removed: [], dead: 1 };
    }
    const oldId = item.id;
    const newId = this.d.newId();
    const { deleted, data } = parse(item);
    await store.outbox.ack([item.seq]);
    const removed = [item.seq];
    await store.del(SYNC_KEYS.idSwaps(oldId));
    if (deleted) return { removed, dead: 0 }; // o servidor nunca teve este registro com este id: não há o que apagar
    const row = (await store.getRows<unknown>(item.entity)).find((one) => one.id === oldId);
    await store.delRow(item.entity, oldId);
    await store.putRow(item.entity, newId, 1, row?.data ?? data);
    await store.put(SYNC_KEYS.idSwaps(newId), String(swaps + 1));
    await store.outbox.push({ entity: item.entity, id: newId, rev: 1, payload: JSON.stringify({ deleted: false, data: row?.data ?? data } satisfies Payload) });

    for (const child of CHILDREN_OF[item.entity] ?? []) {
      const kids = [...live.values()].filter((one) => one.entity === child && parentOf(parse(one).data) === oldId).sort((a, b) => a.seq - b.seq);
      const rows = await store.getRows<unknown>(child);
      const touched = new Set<string>();
      for (const kid of kids) {
        await store.outbox.ack([kid.seq]);
        removed.push(kid.seq);
        const payload = parse(kid);
        const moved = { ...(payload.data as object), [PARENT_FIELD]: newId };
        const kidRow = rows.find((one) => one.id === kid.id);
        const rev = Math.max(kid.rev, kidRow?.rev ?? 0) + 1;
        if (kidRow) await store.putRow(child, kid.id, rev, { ...(kidRow.data as object), [PARENT_FIELD]: newId });
        else await store.put(SYNC_KEYS.tombstone(child, kid.id), String(rev));
        await store.outbox.push({ entity: child, id: kid.id, rev, payload: JSON.stringify({ deleted: payload.deleted, data: moved } satisfies Payload) });
        touched.add(kid.id);
      }
      // Filhos que já tinham saído da fila também passam a apontar para o id novo, e voltam para ela.
      for (const kidRow of rows) {
        if (touched.has(kidRow.id) || parentOf(kidRow.data) !== oldId) continue;
        const moved = { ...(kidRow.data as object), [PARENT_FIELD]: newId };
        await store.putRow(child, kidRow.id, kidRow.rev + 1, moved);
        await store.outbox.push({ entity: child, id: kidRow.id, rev: kidRow.rev + 1, payload: JSON.stringify({ deleted: false, data: moved } satisfies Payload) });
      }
    }
    await forgetItems(store, removed);
    return { removed, dead: 0 };
  }

  /** Depois de mesclar um pai, os filhos pendentes dele voltam para o fim da fila, na ordem original. */
  private async moveChildrenAfter(entity: string, id: string, pending: OutboxItem[]) {
    const children = CHILDREN_OF[entity];
    if (!children) return;
    const { store } = this.d;
    const kids = pending.filter((one) => children.includes(one.entity) && parentOf(parse(one).data) === id).sort((a, b) => a.seq - b.seq);
    const seqs = kids.map(({ seq }) => seq);
    await store.outbox.ack(seqs);
    await forgetItems(store, seqs);
    for (const kid of kids) await store.outbox.push({ entity: kid.entity, id: kid.id, rev: kid.rev, payload: kid.payload });
  }
}

/** Corta o lote em 450 000 bytes de JSON. O primeiro item sempre entra: sozinho, o 413 decide. */
function fitBytes(items: OutboxItem[]): OutboxItem[] {
  let bytes = 0;
  const out: OutboxItem[] = [];
  for (const item of items) {
    const size = JSON.stringify(toOp(item)).length;
    if (out.length > 0 && bytes + size > BATCH_MAX_BYTES) break;
    bytes += size;
    out.push(item);
  }
  return out;
}

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ApiClient } from '@/api/client';
import { createPackApi } from '@/core/api/pack-api';
import { createSyncApi } from '@/core/api/sync-api';
import type { LocalStore } from '@/core/db/local-store';
import { newId } from '@/core/id';
import { SyncEngine } from './engine';
import { DEBOUNCE_MS, startSyncLoop } from './network';
import { summarize, type PendingSummary } from './outbox';
import { heldByPack, loadPack, refreshPack, type RefreshOutcome } from './pack';
import { claimStore } from './store-factory';
import type { EngineState, OfflinePack } from './types';

export interface SyncValue {
  engine: SyncEngine;
  store: LocalStore;
  deviceId: string;
  pack: OfflinePack | null;
  summary: PendingSummary;
  engineState: EngineState;
  /** Falso quando a última tentativa de falar com a API não teve resposta. */
  online: boolean;
  /** Grava no aparelho, entra na fila e agenda o envio para 1 s depois (agrupa gravações seguidas). */
  record: (entity: string, id: string, data: unknown, deleted?: boolean) => Promise<number>;
  /** "Tentar agora": ignora a espera do recuo. */
  flushNow: () => Promise<void>;
  refresh: () => Promise<RefreshOutcome>;
  /** Lê de novo o resumo e o pacote guardados. */
  reload: () => Promise<void>;
  /** Liga um motor novo depois de `stop` (o aluno desistiu de sair da conta). As telas continuam montadas. */
  restart: () => void;
}

const SyncContext = createContext<SyncValue | null>(null);

/** O envio do aluno da sessão. Nulo enquanto o banco local não foi marcado. */
export function useSync(): SyncValue | null {
  return useContext(SyncContext);
}

interface SyncProviderProps {
  client: ApiClient;
  store: LocalStore;
  userId: string;
  /** Diz se este aluno ainda é o da sessão. */
  isCurrentUser: (userId: string) => boolean;
  now?: () => number;
  children?: ReactNode;
}

const EMPTY: PendingSummary = { pending: 0, byEntity: {}, heldByConsent: 0, unsupported: 0, dead: [], firstFailAt: null };

/** A chave por usuário joga fora o motor inteiro quando o aluno troca: a fila de um nunca sai com a sessão de outro. */
export const SyncProvider = (props: SyncProviderProps) => <UserSync key={props.userId} {...props} />;

function UserSync({ client, store, userId, isCurrentUser, now = Date.now, children }: SyncProviderProps) {
  const [base, setBase] = useState<{ engine: SyncEngine; deviceId: string } | null>(null);
  const [pack, setPack] = useState<OfflinePack | null>(null);
  const [summary, setSummary] = useState<PendingSummary>(EMPTY);
  const [engineState, setEngineState] = useState<EngineState>({ kind: 'idle' });
  const [online, setOnline] = useState(true);
  const [generation, setGeneration] = useState(0);
  const alive = useRef(true);
  const nowRef = useRef(now);

  const packApi = useMemo(() => createPackApi(client), [client]);
  const syncApi = useMemo(() => createSyncApi(client), [client]);
  const mine = useCallback(() => isCurrentUser(userId), [isCurrentUser, userId]);

  const reload = useCallback(async () => {
    try {
      const saved = await loadPack(store);
      const next = await summarize(store, heldByPack(saved));
      if (!alive.current) return;
      setPack(saved);
      setSummary(next);
    } catch {
      // O banco fecha na saída da conta.
    }
  }, [store]);

  // Cada aviso do navegador (online/offline) soma 1. Uma resposta de pedido feito antes do último aviso não grava "online":
  // sem isso, o pacote pedido com rede e respondido depois de a rede cair devolvia "online" por cima do aviso (L-131).
  // A resposta do `/healthz` não soma: ela é um pedido como os outros, e o laço já a descarta quando um aviso chega no meio.
  const netSeq = useRef(0);
  const refresh = useCallback(async (): Promise<RefreshOutcome> => {
    const seq = netSeq.current;
    const outcome = await refreshPack(packApi, store, () => nowRef.current(), mine).catch((): RefreshOutcome => 'error');
    if (alive.current && seq === netSeq.current) setOnline(outcome !== 'offline');
    await reload();
    return outcome;
  }, [packApi, store, mine, reload]);

  useEffect(() => {
    alive.current = true;
    let engine: SyncEngine | null = null;
    let stopLoop = () => {};
    void (async () => {
      const { deviceId } = await claimStore(store, userId, newId);
      if (!alive.current) return;
      engine = new SyncEngine({
        store, api: syncApi, now: () => nowRef.current(), newId, deviceId,
        sessionUserId: () => (isCurrentUser(userId) ? userId : null),
        refreshPack: refresh,
      });
      const current = engine;
      current.subscribe(() => {
        if (!alive.current) return;
        setEngineState(current.getState());
        void reload();
      });
      const flush = (force: boolean) => {
        const seq = netSeq.current;
        void current.flush({ force }).then((outcome) => {
          if (!alive.current) return;
          if (outcome.reason === 'offline') setOnline(false);
          else if (outcome.sent > 0 && seq === netSeq.current) setOnline(true);
          // Depois de uma falha, o motor tenta de novo quando o recuo termina.
          const state = current.getState();
          if (state.kind === 'offline') current.schedule(() => flush(false), Math.max(1_000, state.nextTryAt - nowRef.current()));
        }, () => undefined);
      };
      stopLoop = startSyncLoop({
        schedule: (fn, ms) => current.schedule(fn, ms),
        hasPending: async () => (await store.outbox.count()) > 0,
        ping: async () => {
          try {
            const { response } = await client.GET('/healthz');
            return response.ok;
          } catch {
            return false;
          }
        },
        flush,
        onForeground: () => void refresh().then(() => flush(false)),
        onNetwork: (value, from) => {
          if (from === 'event') netSeq.current += 1;
          if (alive.current) setOnline(value);
        },
      });
      setBase({ engine: current, deviceId });
      await reload();
      await refresh();
      flush(false);
    })().catch(() => undefined);
    return () => {
      alive.current = false;
      stopLoop();
      void engine?.stop();
    };
  }, [client, store, userId, isCurrentUser, syncApi, refresh, reload, generation]);

  const restart = useCallback(() => setGeneration((n) => n + 1), []);

  const record = useCallback(async (entity: string, id: string, data: unknown, deleted = false) => {
    if (!base) throw new Error('SYNC_NOT_READY');
    const { engine } = base;
    const seq = await engine.record(entity, id, data, deleted);
    engine.schedule(() => void engine.flush().catch(() => undefined), DEBOUNCE_MS);
    return seq;
  }, [base]);

  const flushNow = useCallback(async () => {
    const seq = netSeq.current;
    const outcome = await base?.engine.flush({ force: true }).catch(() => null);
    if (!outcome || !alive.current) return;
    if (outcome.reason === 'offline') setOnline(false);
    else if (seq === netSeq.current) setOnline(true);
  }, [base]);

  const value = useMemo<SyncValue | null>(
    () => (base ? { engine: base.engine, deviceId: base.deviceId, store, pack, summary, engineState, online, refresh, reload, record, flushNow, restart } : null),
    [base, store, pack, summary, engineState, online, refresh, reload, record, flushNow, restart],
  );

  return <SyncContext value={value}>{children}</SyncContext>;
}

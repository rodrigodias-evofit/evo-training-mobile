import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { SLOW_AFTER_MS, type LoadState } from '@/components/request';
import { createWeekSource, type CurrentWeek, type WeekSource, type WeekSourceDeps } from './api';
import { hasPercent } from './plan';
import type { Marks } from './prescription';

/** Quanto a tela espera a API antes de mostrar a semana guardada no aparelho. */
export const WAIT_WITH_COPY_MS = 1_500;

/** Por que a tela mostra uma leitura antiga. */
export type Outdated = 'updating' | 'offline' | 'error';
type WeekState =
  | Exclude<LoadState<unknown>, { status: 'ready' }>
  | { status: 'ready'; data: CurrentWeek; outdated: Outdated | null };

interface WeekValue {
  state: WeekState;
  marks: Marks;
  /** Versão cujo aviso de republicação o aluno já leu. */
  readVersionId: string | null;
  /** Lê de novo sem tirar da tela a semana que já aparece. */
  refresh: () => Promise<void>;
  /** Lê de novo a pedido do aluno e mostra que está carregando. */
  reload: () => void;
  confirmRead: (versionId: string) => void;
}

const WeekContext = createContext<WeekValue | null>(null);

export function useWeek(): WeekValue {
  const value = useContext(WeekContext);
  if (!value) throw new Error('WEEK_PROVIDER_MISSING');
  return value;
}

const LOADING: WeekState = { status: 'loading', slow: false };

type WeekProviderProps = WeekSourceDeps & {
  /** Troca a origem dos dados sem mudar as telas (L-106): a HIST-ET-019 lê o pacote sem internet. Precisa ser estável. */
  wrapSource?: (source: WeekSource) => WeekSource;
  children?: ReactNode;
};

/**
 * A semana do aluno da sessão, uma só para as abas "Hoje" e "Semana".
 * A chave por usuário joga fora o estado inteiro quando o aluno troca: a semana de um nunca aparece para outro.
 */
export const WeekProvider = (props: WeekProviderProps) => <UserWeek key={props.userId} {...props} />;

function UserWeek({ client, store, userId, isCurrentUser, wrapSource, children }: WeekProviderProps) {
  const source = useMemo(() => {
    const base = createWeekSource({ client, store, userId, isCurrentUser });
    return wrapSource ? wrapSource(base) : base;
  }, [client, store, userId, isCurrentUser, wrapSource]);
  const [state, setState] = useState<WeekState>(LOADING);
  const [marks, setMarks] = useState<Marks>(null);
  const [readVersionId, setReadVersionId] = useState<string | null>(null);
  const current = useRef(0); // número da leitura mais nova; a resposta de uma leitura antiga não vale

  const refresh = useCallback(async () => {
    current.current += 1;
    const id = current.current;
    let answered = false;
    const live = () => id === current.current;
    const apply = (next: (now: WeekState) => WeekState) => {
      if (live()) setState(next);
    };
    const reading = source.readVersion();
    // O aviso só aparece depois que o aplicativo sabe se o aluno já o leu.
    const readCopy = async () => {
      const [copy, version] = await Promise.all([source.readCopy(), reading]);
      if (live() && version) setReadVersionId((now) => now ?? version);
      return copy;
    };

    apply((now) => (now.status !== 'ready' ? LOADING : now.outdated ? { ...now, outdated: 'updating' } : now));
    const copyTimer = setTimeout(() => void readCopy().then((copy) => {
      if (copy && !answered) apply((now) => (now.status === 'ready' ? now : { status: 'ready', data: copy, outdated: 'updating' }));
    }), WAIT_WITH_COPY_MS);
    const slowTimer = setTimeout(() => apply((now) => (now.status === 'loading' ? { ...now, slow: true } : now)), SLOW_AFTER_MS);

    const answer = await source.fetchWeek();
    answered = true;
    clearTimeout(copyTimer);
    clearTimeout(slowTimer);
    const copy = await readCopy();
    if (!live()) return;

    if (answer.ok) {
      const { data } = answer;
      setState({ status: 'ready', data, outdated: null });
      void source.saveCopy(data);
      if (!hasPercent(data)) return;
      const found = await source.fetchMarks();
      if (found && live()) setMarks(found);
      return;
    }
    const { refusal } = answer;
    // Sem acesso ou sem o aceite dos termos, a semana guardada não aparece.
    if (refusal.failure === 'forbidden' || refusal.failure === 'consent') return setState({ status: 'failed', refusal });
    const outdated: Outdated = refusal.failure === 'offline' ? 'offline' : 'error';
    setState((now) => {
      if (now.status === 'ready') return { ...now, outdated };
      return copy ? { status: 'ready', data: copy, outdated } : { status: 'failed', refusal };
    });
  }, [source]);

  useEffect(() => {
    // A aba que abre primeiro já pode ter começado a leitura.
    if (current.current === 0) void refresh();
    // O dia pode ter virado com o aplicativo em segundo plano.
    const listener = AppState.addEventListener('change', (status) => {
      if (status === 'active') void refresh();
    });
    return () => {
      current.current += 1;
      listener?.remove();
    };
  }, [refresh]);

  const reload = useCallback(() => {
    setState(LOADING);
    void refresh();
  }, [refresh]);

  const confirmRead = useCallback((versionId: string) => {
    setReadVersionId(versionId);
    void source.markRead(versionId);
  }, [source]);

  const value = useMemo(() => ({ state, marks, readVersionId, refresh, reload, confirmRead }), [state, marks, readVersionId, refresh, reload, confirmRead]);
  return <WeekContext value={value}>{children}</WeekContext>;
}

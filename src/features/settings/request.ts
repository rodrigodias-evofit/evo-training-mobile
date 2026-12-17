import { useCallback, useEffect, useRef, useState } from 'react';

/** `consent`: a API recusou porque falta uma autorização ou porque ela foi revogada. */
export type Failure = 'offline' | 'forbidden' | 'consent' | 'error';
export type Outcome<T> = { ok: true; data: T } | { ok: false; failure: Failure; status: number | null };

/** Depois deste tempo, a tela diz que está demorando e oferece nova tentativa. */
export const SLOW_AFTER_MS = 10_000;

interface ApiResult<T> {
  data?: T;
  error?: { error?: { code?: string } };
  response: Response;
}

/** Traduz a resposta da API, ou a falta dela, para o estado que a tela mostra. */
export async function request<T>(call: Promise<ApiResult<T>>): Promise<Outcome<T>> {
  try {
    const { data, error, response } = await call;
    if (response.ok) return { ok: true, data: data as T };
    const failure = response.status !== 403 ? 'error' : error?.error?.code === 'CONSENT_REQUIRED' ? 'consent' : 'forbidden';
    return { ok: false, failure, status: response.status };
  } catch (error) {
    // `SyntaxError`: houve resposta, mas ela não é da API.
    return { ok: false, failure: error instanceof SyntaxError ? 'error' : 'offline', status: null };
  }
}

export type LoadState<T> =
  | { status: 'loading'; slow: boolean }
  | { status: 'failed'; failure: Failure }
  | { status: 'ready'; data: T };

/** Carrega ao abrir a tela. `load` precisa ser estável (`useCallback`). Uma resposta antiga nunca troca a nova. */
export function useLoad<T>(load: () => Promise<Outcome<T>>) {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading', slow: false });
  const current = useRef(0);

  const run = useCallback(async () => {
    current.current += 1;
    const id = current.current;
    const apply = (next: LoadState<T>) => {
      if (id === current.current) setState(next);
    };
    const timer = setTimeout(() => apply({ status: 'loading', slow: true }), SLOW_AFTER_MS);
    const outcome = await load();
    clearTimeout(timer);
    apply(outcome.ok ? { status: 'ready', data: outcome.data } : { status: 'failed', failure: outcome.failure });
  }, [load]);

  const reload = useCallback(() => {
    setState({ status: 'loading', slow: false });
    return run();
  }, [run]);

  useEffect(() => {
    void run();
    return () => {
      current.current += 1;
    };
  }, [run]);

  const setData = useCallback((data: T) => setState({ status: 'ready', data }), []);
  return { state, reload, setData };
}

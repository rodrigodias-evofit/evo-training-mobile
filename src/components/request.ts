import { useCallback, useEffect, useRef, useState } from 'react';
import { messages } from '@/core/i18n/messages.pt-BR';

/** Depois deste tempo, a tela diz que está demorando. */
export const SLOW_AFTER_MS = 10_000;

/** `consent`: a API recusou porque falta uma autorização ou porque ela foi revogada. */
export type Failure = 'offline' | 'forbidden' | 'consent' | 'limited' | 'error';

/** Por que a API não atendeu. `status` é nulo quando não houve resposta da API. */
export interface Refusal {
  failure: Failure;
  status: number | null;
  code: string | null;
  /** O objeto de `error.details`, no formato de `x-details-item` do contrato. Vazio quando a API não manda nada. */
  details: Record<string, unknown>;
  retryAfterSec: number | null;
}
export type Answer<T> = { ok: true; data: T } | { ok: false; refusal: Refusal };

interface ApiResult<T> {
  data?: T;
  error?: { error?: { code?: string; details?: unknown[]; retryAfterSec?: number | null } };
  response: Response;
}

function failureOf(status: number, code: string | null): Failure {
  if (status === 429) return 'limited';
  if (status !== 403) return 'error';
  return code === 'CONSENT_REQUIRED' ? 'consent' : 'forbidden';
}

export const refusalOf = (status: number, code: string | null, retryAfterSec: number | null, details: unknown[] = []): Refusal => ({
  failure: failureOf(status, code), status, code, retryAfterSec, details: (details[0] ?? {}) as Record<string, unknown>,
});

/** `expected` é o status do contrato. Outro status de sucesso vem de outra origem, como a rede do ginásio. */
export async function call<T>(result: Promise<ApiResult<T>>, expected: number): Promise<Answer<T>> {
  try {
    const { data, error, response } = await result;
    if (response.status === expected) return { ok: true, data: data as T };
    const body = error?.error;
    return { ok: false, refusal: refusalOf(response.status, body?.code ?? null, body?.retryAfterSec ?? null, body?.details) };
  } catch (error) {
    // `SyntaxError`: houve resposta, mas ela não é da API.
    const failure = error instanceof SyntaxError ? 'error' : 'offline';
    return { ok: false, refusal: { failure, status: null, code: null, details: {}, retryAfterSec: null } };
  }
}

export function limitedText(retryAfterSec: number | null): string {
  if (retryAfterSec === null) return messages.login.limited;
  return `${messages.login.limited} ${messages.login.retryIn(Math.max(1, Math.ceil(retryAfterSec / 60)))}`;
}

/** Texto da recusa para mostrar no formulário, sem tirar da tela o que a pessoa digitou. */
export function refusalText(refusal: Refusal, offlineHelp: string): string {
  switch (refusal.failure) {
    case 'offline':
      return `${messages.state.offline} ${offlineHelp}`;
    case 'limited':
      return limitedText(refusal.retryAfterSec);
    case 'forbidden':
      return `${messages.state.forbidden} ${messages.state.forbiddenHelp}`;
    case 'consent':
      return messages.state.consentNeeded(messages.consentTerms.missing);
    default:
      return refusal.status === 400 || refusal.status === 422 ? messages.account.checkFields : messages.state.error;
  }
}

/** Uma ação por vez. `slow` liga quando a resposta demora. */
export function useSending() {
  const [sending, setSending] = useState(false);
  const [slow, setSlow] = useState(false);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function run(action: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    timer.current = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    try {
      await action();
    } finally {
      clearTimeout(timer.current);
      busy.current = false;
      setSending(false);
      setSlow(false);
    }
  }
  return { sending, slow, run };
}

export type LoadState<T> =
  | { status: 'loading'; slow: boolean }
  | { status: 'failed'; refusal: Refusal }
  | { status: 'ready'; data: T };

/** Carrega ao abrir a tela. `load` precisa ser estável (`useCallback`). Uma resposta antiga nunca troca a nova. */
export function useLoad<T>(load: () => Promise<Answer<T>>) {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading', slow: false });
  const current = useRef(0);

  const run = useCallback(async () => {
    current.current += 1;
    const id = current.current;
    const apply = (next: LoadState<T>) => {
      if (id === current.current) setState(next);
    };
    const timer = setTimeout(() => apply({ status: 'loading', slow: true }), SLOW_AFTER_MS);
    const answer = await load();
    clearTimeout(timer);
    apply(answer.ok ? { status: 'ready', data: answer.data } : { status: 'failed', refusal: answer.refusal });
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

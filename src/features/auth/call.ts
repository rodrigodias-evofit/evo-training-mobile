import { useEffect, useRef, useState } from 'react';
import { messages } from '@/core/i18n/messages.pt-BR';

/** Depois deste tempo, a tela diz que está demorando. */
export const SLOW_AFTER_MS = 10_000;

/** Por que a API não atendeu. `status` é nulo quando não houve resposta da API. */
export interface Refusal {
  offline: boolean;
  status: number | null;
  code: string | null;
  retryAfterSec: number | null;
}
export type Answer<T> = { ok: true; data: T } | { ok: false; refusal: Refusal };

interface ApiResult<T> {
  data?: T;
  error?: { error?: { code?: string; retryAfterSec?: number | null } };
  response: Response;
}

/** `expected` é o status do contrato. Outro status de sucesso vem de outra origem, como a rede do ginásio. */
export async function call<T>(result: Promise<ApiResult<T>>, expected: number): Promise<Answer<T>> {
  try {
    const { data, error, response } = await result;
    if (response.status === expected) return { ok: true, data: data as T };
    return { ok: false, refusal: { offline: false, status: response.status, code: error?.error?.code ?? null, retryAfterSec: error?.error?.retryAfterSec ?? null } };
  } catch (error) {
    // `SyntaxError`: houve resposta, mas ela não é da API.
    return { ok: false, refusal: { offline: !(error instanceof SyntaxError), status: null, code: null, retryAfterSec: null } };
  }
}

export type Failure = 'offline' | 'forbidden' | 'consent' | 'limited' | 'error';

export function failureOf({ offline, status, code }: Refusal): Failure {
  if (offline) return 'offline';
  if (status === 429) return 'limited';
  if (status !== 403) return 'error';
  return code === 'CONSENT_REQUIRED' ? 'consent' : 'forbidden';
}

export function limitedText(retryAfterSec: number | null): string {
  if (retryAfterSec === null) return messages.login.limited;
  return `${messages.login.limited} ${messages.login.retryIn(Math.max(1, Math.ceil(retryAfterSec / 60)))}`;
}

/** Texto da recusa para mostrar no formulário, sem tirar da tela o que a pessoa digitou. */
export function refusalText(refusal: Refusal, offlineHelp: string): string {
  switch (failureOf(refusal)) {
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

/** A mesma regra da API (`PASSWORD_WEAK`). */
export const passwordFits = (password: string) => password.length >= 10 && password.length <= 128;

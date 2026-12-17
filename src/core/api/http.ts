/**
 * Leitura das respostas da API para o envio e o pacote. O cliente (`@/api/client`) já manda
 * `Authorization: Bearer <token do TokenVault>` e `X-Evo-Client: mobile/<versão>`.
 */
export interface HttpAnswer<T> {
  status: number;
  data: T | undefined;
  code: string | null;
  retryAfterSec: number | null;
  headers: Headers;
}

/** `network`: sem resposta. `foreign`: houve resposta, mas ela não é da API (por exemplo, a página de login da rede do ginásio). */
export type HttpFailure = { status: 'network' } | { status: 'foreign' };

interface ClientResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/** Só estes códigos encerram a sessão. Um 401 de outra origem não encerra. */
export const SESSION_OVER = new Set(['AUTH_REQUIRED', 'AUTH_SESSION_REVOKED']);

export async function read<T>(call: () => Promise<ClientResult<T>>): Promise<HttpAnswer<T> | HttpFailure> {
  try {
    const { data, error, response } = await call();
    const body = (error as { error?: { code?: unknown; retryAfterSec?: unknown } } | undefined)?.error;
    const header = Number(response.headers.get('Retry-After'));
    const fromBody = typeof body?.retryAfterSec === 'number' ? body.retryAfterSec : null;
    return {
      status: response.status,
      data,
      code: typeof body?.code === 'string' ? body.code : null,
      retryAfterSec: fromBody ?? (Number.isFinite(header) && header > 0 ? header : null),
      headers: response.headers,
    };
  } catch (error) {
    return error instanceof SyntaxError ? { status: 'foreign' } : { status: 'network' };
  }
}

/** 401 com código de sessão encerrada. */
export const isSessionOver = (answer: HttpAnswer<unknown>) => answer.status === 401 && SESSION_OVER.has(answer.code ?? '');

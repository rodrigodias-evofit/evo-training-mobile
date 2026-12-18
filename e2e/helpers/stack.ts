// HIST-ET-020: acesso à pilha real da API (evo-training-api: scripts/e2e-stack.mjs up e scripts/e2e-seed.mjs).
// Lê test/e2e/out/.stack.json e seed.json da cópia da API ao lado deste repositório (ou de E2E_API_DIR).
// O segredo do PDF gravado em .stack.json nunca é lido para fora deste arquivo nem impresso.
import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const here = resolve(__dirname, '..', '..');

function apiDir(): string {
  if (process.env.E2E_API_DIR) return resolve(process.env.E2E_API_DIR);
  const sibling = resolve(here, '..', basename(here).replace('evo-training-mobile', 'evo-training-api'));
  return existsSync(sibling) ? sibling : resolve(here, '..', 'evo-training-api');
}

const OUT = join(apiDir(), 'test', 'e2e', 'out');

export interface Person { id: string; email: string; name: string }
export interface Team { name: string; teamId: string; admin: Person; coach: Person; athlete: Person }
export interface Seed { password: string; apiUrl: string; A: Team; B: Team }

/** A pilha e a semente existem? Sem elas o teste do ciclo é pulado. */
export const stackReady = existsSync(join(OUT, '.stack.json')) && existsSync(join(OUT, 'seed.json'));

export function loadSeed(): Seed {
  return JSON.parse(readFileSync(join(OUT, 'seed.json'), 'utf8')) as Seed;
}

/** Endereço da API da pilha (só esse campo sai de .stack.json). */
export function apiUrl(): string {
  return (JSON.parse(readFileSync(join(OUT, '.stack.json'), 'utf8')) as { apiUrl: string }).apiUrl;
}

export interface Res { status: number; body: any; headers: Headers }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Cliente fetch mínimo da API real. */
export function makeApi(base: string) {
  async function call(method: string, path: string, body?: unknown, token?: string, extra: Record<string, string> = {}): Promise<Res> {
    const headers: Record<string, string> = { accept: 'application/json', ...extra };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    const r = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    return { status: r.status, body: parsed, headers: r.headers };
  }
  return {
    get: (path: string, token?: string) => call('GET', path, undefined, token),
    post: (path: string, body: unknown, token?: string, idem?: string) => call('POST', path, body, token, idem ? { 'idempotency-key': idem } : {}),
    put: (path: string, body: unknown, token?: string, ifMatch?: number) => call('PUT', path, body, token, ifMatch === undefined ? {} : { 'if-match': String(ifMatch) }),
    /** Entra com a senha de teste. 429 (30 entradas por minuto por IP) espera o tempo pedido e tenta de novo. */
    async login(email: string, password: string, client: 'web' | 'mobile' = 'web'): Promise<string> {
      for (let i = 0; i < 10; i++) {
        const r = await call('POST', '/v1/auth/login', { email, password, client });
        if (r.status === 200) return r.body.token as string;
        if (r.status !== 429) throw new Error(`login ${email}: ${r.status}`);
        await sleep(1000 * (r.body?.error?.retryAfterSec ?? 5));
      }
      throw new Error(`login ${email}: limitado depois de 10 tentativas`);
    },
  };
}

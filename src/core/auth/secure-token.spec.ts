import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '@/api/client';
import { SecureStoreVault } from './secure-store-vault';
import { MemoryVault, type TokenVault } from './token-vault';

const TOKEN = 'token-de-teste-que-nao-pode-vazar';
const secure = vi.hoisted(() => ({ items: new Map<string, string>(), options: [] as unknown[] }));

vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async (key: string) => secure.items.get(key) ?? null,
  setItemAsync: async (key: string, value: string, options: unknown) => {
    secure.items.set(key, value);
    secure.options.push(options);
  },
  deleteItemAsync: async (key: string) => void secure.items.delete(key),
}));

beforeEach(() => {
  secure.items.clear();
  secure.options = [];
});

describe.each<[string, () => TokenVault]>([
  ['MemoryVault', () => new MemoryVault()],
  ['SecureStoreVault', () => new SecureStoreVault()],
])('%s', (_, make) => {
  it('guarda, devolve e limpa o token', async () => {
    const vault = make();
    expect(await vault.get()).toBeNull();
    await vault.set(TOKEN);
    expect(await vault.get()).toBe(TOKEN);
    await vault.clear();
    expect(await vault.get()).toBeNull();
  });
});

it('SecureStoreVault usa só a chave evo_token, presa a este aparelho e sem biometria', async () => {
  const vault = new SecureStoreVault();
  await vault.set(TOKEN);
  expect([...secure.items]).toEqual([['evo_token', TOKEN]]);
  expect(secure.options).toEqual([{ keychainAccessible: 6 }]);
  await vault.clear();
  expect(secure.items.size).toBe(0);
});

it('MemoryVault não mostra o token quando alguém o transforma em texto', async () => {
  const vault = new MemoryVault();
  await vault.set(TOKEN);
  expect(JSON.stringify(vault) + String(vault) + Object.values(vault).join()).not.toContain(TOKEN);
});

it('o cliente lê o vault a cada chamada, envia X-Evo-Client e não escreve o token em log', async () => {
  const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => undefined));
  const sent: Headers[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    sent.push(request.headers);
    return Response.json({ ok: true });
  });
  const vault = new MemoryVault();
  const client = createApiClient({ baseUrl: 'http://api.test', getToken: () => vault.get() });

  await client.GET('/healthz');
  await vault.set(TOKEN);
  await client.GET('/healthz');
  await vault.clear();
  await client.GET('/healthz');

  expect(sent.map((headers) => headers.get('authorization'))).toEqual([null, `Bearer ${TOKEN}`, null]);
  expect(sent.every((headers) => headers.get('x-evo-client') === 'mobile/0.8.0')).toBe(true);
  expect(JSON.stringify(logs.map((spy) => spy.mock.calls))).not.toContain(TOKEN);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

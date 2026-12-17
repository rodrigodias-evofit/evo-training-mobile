import { afterEach, expect, it, vi } from 'vitest';
import { createApiClient } from './client';

afterEach(() => vi.unstubAllGlobals());

function setup(token: string | null) {
  const seen: (string | null)[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    seen.push(request.headers.get('Authorization'));
    return new Response(null, { status: 204 });
  });
  return { seen, client: createApiClient({ baseUrl: 'http://api.test', getToken: async () => token }) };
}

it('usa o token do cofre', async () => {
  const { seen, client } = setup('atual');
  await client.POST('/v1/auth/logout');
  expect(seen).toEqual(['Bearer atual']);
});

it('o aviso de saída leva o token antigo, mesmo que outro aluno já tenha entrado', async () => {
  const { seen, client } = setup('de-quem-entrou-depois');
  await client.POST('/v1/auth/logout', { headers: { Authorization: 'Bearer antigo' } });
  expect(seen).toEqual(['Bearer antigo']);
});

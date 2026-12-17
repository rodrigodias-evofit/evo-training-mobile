import createClient from 'openapi-fetch';
import type { paths } from './schema';

export interface ApiClientOptions {
  baseUrl: string;
  getToken: () => Promise<string | null>;
}

export function createApiClient({ baseUrl, getToken }: ApiClientOptions) {
  const client = createClient<paths>({ baseUrl, headers: { 'X-Evo-Client': 'mobile/0.4.0' } });
  client.use({
    async onRequest({ request }) {
      if (request.headers.has('Authorization')) return request; // quem chamou já escolheu o token (aviso de saída)
      const token = await getToken();
      if (token) request.headers.set('Authorization', `Bearer ${token}`);
      return request;
    },
  });
  return client;
}

export type ApiClient = ReturnType<typeof createApiClient>;

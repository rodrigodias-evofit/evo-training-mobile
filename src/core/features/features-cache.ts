import { useEffect, useState } from 'react';
import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { read } from '@/core/api/http';
import type { LocalStore } from '@/core/db/local-store';

/** Chaves gerais da rota `GET /v1/features`, iguais para todas as equipes (HIST-ET-010). */
export type Features = components['schemas']['FeaturesResponse'];

/** Chave `kv` do último valor lido. A saída da conta apaga o banco local, e com ele esta chave. */
export const FEATURES_KEY = 'features.last';

const isFeatures = (value: unknown): value is Features =>
  typeof value === 'object' && value !== null &&
  typeof (value as Features).realPhotoAi === 'boolean' && typeof (value as Features).bodyFatEstimate === 'boolean';

/** Último valor guardado no aparelho. Nulo quando o aparelho nunca leu as chaves. */
export async function readFeatures(store: LocalStore): Promise<Features | null> {
  const text = await store.get(FEATURES_KEY);
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return isFeatures(value) ? { realPhotoAi: value.realPhotoAi, bodyFatEstimate: value.bodyFatEstimate } : null;
  } catch {
    return null;
  }
}

/** Lê as chaves na API e guarda o valor. Sem resposta válida, devolve nulo e o valor guardado continua. */
export async function refreshFeatures(client: ApiClient, store: LocalStore): Promise<Features | null> {
  const answer = await read(() => client.GET('/v1/features'));
  if (answer.status !== 200 || !isFeatures(answer.data)) return null;
  const features: Features = { realPhotoAi: answer.data.realPhotoAi, bodyFatEstimate: answer.data.bodyFatEstimate };
  await store.transaction(() => store.put(FEATURES_KEY, JSON.stringify(features)));
  return features;
}

/**
 * Chaves gerais para a tela. Primeiro vale o valor guardado; a cada abertura com internet, a tela lê de novo na API.
 * `null`: o aparelho nunca leu as chaves. A tela trata `null` como desligado.
 */
export function useFeatures(client: ApiClient, store: LocalStore | undefined, online: boolean): Features | null {
  const [features, setFeatures] = useState<Features | null>(null);
  useEffect(() => {
    if (!store) return;
    let alive = true;
    void (async () => {
      const saved = await readFeatures(store).catch(() => null);
      if (alive && saved) setFeatures(saved);
      if (!online) return;
      const fresh = await refreshFeatures(client, store).catch(() => null);
      if (alive && fresh) setFeatures(fresh);
    })();
    return () => void (alive = false);
  }, [client, store, online]);
  return features;
}

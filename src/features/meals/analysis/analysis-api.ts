import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { read } from '@/core/api/http';
import { newId } from '@/core/id';
import type { MealDto } from '../meal-store';

/**
 * Rotas da análise de refeição (HIST-ET-024): 86 pede, 84 (com `mealId`) acompanha e 87 confirma.
 * Nada daqui vai para registro ou console: a resposta traz texto e valores da refeição.
 */
export type MealAnalysis = components['schemas']['MealAnalysisDto'];
export type ConfirmBody = components['schemas']['ConfirmMealAnalysisRequest'];

/** Motivos de recusa que a tela distingue. Os códigos de IA ficam iguais aos da API, para o texto do motivo. */
export type RequestFailure =
  | 'offline' | 'flag_off' | 'consent' | 'conflict' | 'no_photo' | 'not_found' | 'AI_BUDGET_EXCEEDED' | 'AI_USER_LIMIT' | 'error';

export type RequestAnswer = { ok: true; analysisId: string } | { ok: false; reason: RequestFailure };

/** Rota 86. Cada toque em "Analisar" leva uma `Idempotency-Key` nova. */
export async function requestAnalysis(client: ApiClient, mealId: string, key: string = newId()): Promise<RequestAnswer> {
  const answer = await read(() =>
    client.POST('/v1/athletes/me/meals/{mealId}/analysis', { params: { path: { mealId }, header: { 'Idempotency-Key': key } }, body: {} }));
  if (answer.status === 'network' || answer.status === 'foreign') return { ok: false, reason: 'offline' };
  if (answer.status === 202 && answer.data) return { ok: true, analysisId: answer.data.analysisId };
  const code = answer.code;
  if (code === 'FEATURE_DISABLED') return { ok: false, reason: 'flag_off' };
  if (code === 'CONSENT_REQUIRED') return { ok: false, reason: 'consent' };
  if (code === 'AI_BUDGET_EXCEEDED' || code === 'AI_USER_LIMIT') return { ok: false, reason: code };
  if (answer.status === 409 && code === 'CONFLICT') return { ok: false, reason: 'conflict' };
  if (answer.status === 422 && code === 'VALIDATION_FAILED') return { ok: false, reason: 'no_photo' };
  if (answer.status === 404) return { ok: false, reason: 'not_found' };
  return { ok: false, reason: 'error' };
}

export type MealAnswer = { ok: true; meal: MealDto | null } | { ok: false; reason: 'offline' | 'consent' | 'error' };

/** Rota 84 com `mealId`: a refeição do próprio aluno, com o campo `analysis`. Lista vazia: a refeição não existe no servidor. */
export async function fetchMeal(client: ApiClient, mealId: string): Promise<MealAnswer> {
  const answer = await read(() => client.GET('/v1/athletes/{athleteId}/meals', { params: { path: { athleteId: 'me' }, query: { mealId } } }));
  if (answer.status === 'network' || answer.status === 'foreign') return { ok: false, reason: 'offline' };
  if (answer.status === 403 && answer.code === 'CONSENT_REQUIRED') return { ok: false, reason: 'consent' };
  const items = (answer.data as { items?: MealDto[] } | undefined)?.items;
  if (answer.status !== 200 || !Array.isArray(items)) return { ok: false, reason: 'error' };
  return { ok: true, meal: items.find(({ id }) => id === mealId) ?? null };
}

export type ConfirmAnswer = { ok: true; meal: MealDto } | { ok: false; reason: 'offline' | 'consent' | 'gone' | 'invalid' | 'error' };

/** Rota 87. Devolve a refeição com os valores confirmados e a `rev` nova. */
export async function confirmAnalysis(client: ApiClient, mealId: string, body: ConfirmBody): Promise<ConfirmAnswer> {
  const answer = await read(() => client.POST('/v1/athletes/me/meals/{mealId}/analysis/confirm', { params: { path: { mealId } }, body }));
  if (answer.status === 'network' || answer.status === 'foreign') return { ok: false, reason: 'offline' };
  if (answer.status === 200 && answer.data) return { ok: true, meal: answer.data };
  if (answer.code === 'CONSENT_REQUIRED') return { ok: false, reason: 'consent' };
  if (answer.status === 409 || answer.status === 404) return { ok: false, reason: 'gone' };
  if (answer.status === 400 || answer.status === 422) return { ok: false, reason: 'invalid' };
  return { ok: false, reason: 'error' };
}

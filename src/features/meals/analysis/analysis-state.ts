import { messages } from '@/core/i18n/messages.pt-BR';
import type { OfflinePack } from '@/core/sync/types';

const t = messages.mealAnalysis;

export type MealAiState = OfflinePack['consents']['meal_ai'];

export type AnalyzeGate =
  | { show: true }
  | { show: false; reason: 'FLAG_OFF' | 'CONSENT_MISSING' | 'NO_PHOTO' | 'OFFLINE' | 'UNKNOWN' };

/**
 * O botão "Analisar" só aparece com a chave `real_photo_ai` ligada, a autorização (b) `meal_ai` concedida no texto
 * vigente, foto e internet. `stale` (texto novo) vale como não concedida (L-41). Chave nunca lida (`null`): sem botão.
 */
export function analyzeGate(i: { realPhotoAi: boolean | null; mealAi: MealAiState; hasPhoto: boolean; online: boolean }): AnalyzeGate {
  if (i.realPhotoAi === null) return { show: false, reason: 'UNKNOWN' };
  if (!i.realPhotoAi) return { show: false, reason: 'FLAG_OFF' };
  if (i.mealAi !== 'granted') return { show: false, reason: 'CONSENT_MISSING' };
  if (!i.hasPhoto) return { show: false, reason: 'NO_PHOTO' };
  if (!i.online) return { show: false, reason: 'OFFLINE' };
  return { show: true };
}

/** Texto do motivo de uma falha: `failureCode` da análise ou código de erro da rota 86. */
export const failureText = (code: string | null | undefined) => (code ? t.failure[code] : undefined) ?? t.failureOther;

/** A tela consulta a rota 84 a cada 2 s. */
export const POLL_MS = 2_000;
/** Depois de 10 s, a tela mostra "Está demorando" com "Tentar de novo". */
export const SLOW_MS = 10_000;
/** Depois de 90 s sem resposta, a tela para de consultar e mostra "A IA demorou demais." */
export const MAX_WAIT_MS = 90_000;

/** Estados da análise que encerram a consulta. `discarded` e ausência de análise também encerram: não há o que esperar. */
export type PollStep = 'wait' | 'ready' | 'failed' | 'confirmed' | 'none' | 'timeout';

export function pollStep(status: string | null | undefined, elapsedMs: number): PollStep {
  if (status === 'ready' || status === 'failed' || status === 'confirmed') return status;
  if (status !== 'pending') return 'none';
  return elapsedMs >= MAX_WAIT_MS ? 'timeout' : 'wait';
}

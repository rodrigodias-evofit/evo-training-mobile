import type { components } from '@/api/schema';

export type ConsentStatus = components['schemas']['ConsentStatus'];
export type ConsentKind = ConsentStatus['kind'];

/** A ordem fixa da API e da tela. */
export const CONSENT_KINDS: readonly ConsentKind[] = ['health', 'health_diary', 'meal_ai', 'album', 'album_coach', 'bodyfat'];
export const isConsentKind = (text: string | undefined): text is ConsentKind => CONSENT_KINDS.some((kind) => kind === text);

export type Feature = 'workout' | 'wod' | 'pdf' | 'pain_alert' | 'injury' | 'meal_log' | 'measure_log' | 'meal_ai' | 'album' | 'bodyfat';

/** De quais autorizações cada função depende. Treino, WOD e PDF não dependem de nenhuma. */
export const REQUIRED: Record<Feature, ConsentKind[]> = {
  workout: [], wod: [], pdf: [],
  pain_alert: ['health'], injury: ['health'], meal_log: ['health_diary'], measure_log: ['health_diary'],
  meal_ai: ['health_diary', 'meal_ai'], album: ['album'], bodyfat: ['bodyfat'],
};
export const requiredConsents = (f: Feature): ConsentKind[] => REQUIRED[f];

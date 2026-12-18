import { messages } from '@/core/i18n/messages.pt-BR';
import type { PhotoProcessor, PhotoSource, ProcessedPhoto } from './photo-source';

/** Lado maior da foto enviada, em pixels. */
export const MAX_SIDE = 1600;
/** Qualidade do JPEG (0 a 1). */
export const JPEG_QUALITY = 0.82;
/** Limite da rota 88. */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

export class PhotoTooLargeError extends Error {
  constructor() {
    super(messages.meals.photoTooLarge);
    this.name = 'PhotoTooLargeError';
  }
}

/** Medida nova com o lado maior em `max`, sem aumentar foto pequena. Nulo quando a foto já cabe. */
export function fitInside(width: number, height: number, max = MAX_SIDE): { width: number; height: number } | null {
  const big = Math.max(width, height);
  if (big <= max) return null;
  const scale = max / big;
  return width >= height ? { width: max, height: Math.max(1, Math.round(height * scale)) } : { width: Math.max(1, Math.round(width * scale)), height: max };
}

/** Confere o resultado do processador. A foto nunca sai do aparelho sem passar por aqui. */
export function assertProcessed(photo: ProcessedPhoto): ProcessedPhoto {
  if (photo.bytes > MAX_PHOTO_BYTES) throw new PhotoTooLargeError();
  if (Math.max(photo.width, photo.height) > MAX_SIDE) throw new Error('PHOTO_NOT_REDUCED');
  return photo;
}

/**
 * Escolhe e reduz a foto. Nulo quando o aluno desiste.
 * A cópia do seletor sai do cache logo depois da redução: só o JPEG reduzido segue para a tela e para o envio.
 * Se a redução falha, nenhum arquivo da foto fica no cache.
 */
export async function preparePhoto(d: { source: PhotoSource; processor: PhotoProcessor }, from: 'camera' | 'library'): Promise<ProcessedPhoto | null> {
  const picked = await d.source.pick(from);
  if (!picked) return null;
  let processed: ProcessedPhoto | null = null;
  try {
    processed = await d.processor.process(picked.uri, picked.width, picked.height);
    return assertProcessed(processed);
  } catch (error) {
    if (processed) await d.processor.discard(processed.uri);
    throw error;
  } finally {
    if (processed?.uri !== picked.uri) await d.processor.discard(picked.uri);
  }
}

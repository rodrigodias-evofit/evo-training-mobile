import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { assertProcessed, fitInside, JPEG_QUALITY } from './photo-processor';
import type { PhotoProcessor, ProcessedPhoto } from './photo-source';

/** Tamanho do arquivo do resultado. No aparelho, `expo-file-system`; na web, o `blob:` do canvas. */
export type SizeOf = (uri: string) => Promise<number>;

/**
 * Reduz a foto no aparelho com `expo-image-manipulator` (API `ImageManipulator.manipulate`, versão 58).
 * A imagem é desenhada de novo e salva como JPEG: o arquivo novo não leva EXIF, local nem outros metadados.
 * O servidor reprocessa de novo (rota 88); esta etapa só tira o local antes de a foto sair do aparelho.
 */
export class ExpoPhotoProcessor implements PhotoProcessor {
  constructor(private readonly sizeOf: SizeOf) {}

  async process(uri: string, width: number, height: number): Promise<ProcessedPhoto> {
    const context = ImageManipulator.manipulate(uri);
    const target = fitInside(width, height);
    if (target) context.resize(target);
    const image = await context.renderAsync();
    try {
      const saved = await image.saveAsync({ compress: JPEG_QUALITY, format: SaveFormat.JPEG, base64: false });
      return assertProcessed({ uri: saved.uri, width: saved.width, height: saved.height, bytes: await this.sizeOf(saved.uri) });
    } finally {
      image.release();
      context.release();
    }
  }
}

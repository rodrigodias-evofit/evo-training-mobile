/**
 * Foto de refeição (HIST-ET-023). Só interfaces: a escolha da implementação fica em `photo-upload.ts`.
 * O aparelho usa a câmera e a galeria; a exportação web (teste) usa `FakePhotoSource`, com um `<input type=file>`.
 */
export interface PickedPhoto {
  uri: string;
  width: number;
  height: number;
}

export interface ProcessedPhoto extends PickedPhoto {
  /** Tamanho do JPEG reduzido, em bytes. */
  bytes: number;
}

export interface PhotoSource {
  /** Nulo quando o aluno desiste ou não dá a permissão. */
  pick(from: 'camera' | 'library'): Promise<PickedPhoto | null>;
}

export interface PhotoProcessor {
  /** Lado maior até 1600 px, JPEG com qualidade 0,82 e sem EXIF. Lança `PhotoTooLargeError` acima de 10 MB. */
  process(uri: string, width: number, height: number): Promise<ProcessedPhoto>;
  /**
   * Apaga um arquivo de foto que o aplicativo criou: o JPEG reduzido ou a cópia do seletor.
   * Só apaga dentro da pasta de cache do aplicativo; a foto original da galeria nunca é tocada. Nunca lança erro.
   */
  discard(uri: string): Promise<void>;
}

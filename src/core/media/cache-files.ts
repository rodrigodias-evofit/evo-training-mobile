import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import type { RemoveFile } from './expo-photo-processor';

/** O que a limpeza usa de um arquivo ou de uma pasta do `expo-file-system`. */
export interface CacheEntry {
  delete(): void;
}

const PARENT = /(^|\/)\.\.(\/|$)/;

/** Verdadeiro só para um endereço dentro de `cacheUri`, sem `..` (também codificado). */
export function insideCache(cacheUri: string, uri: string): boolean {
  const base = cacheUri.endsWith('/') ? cacheUri : `${cacheUri}/`;
  if (!uri.startsWith(base) || uri.length === base.length) return false;
  try {
    return !PARENT.test(decodeURIComponent(uri.slice(base.length)));
  } catch {
    return false;
  }
}

/**
 * Apaga um arquivo de foto só quando ele está dentro da pasta de cache do aplicativo.
 * O JPEG reduzido (`expo-image-manipulator`) e a cópia do seletor (`expo-image-picker`) ficam lá.
 * Um endereço de fora, como a foto original da galeria, nunca é apagado.
 */
export function cacheFileRemover(cacheUri: () => string, open: (uri: string) => CacheEntry & { exists: boolean }): RemoveFile {
  return async (uri) => {
    if (!insideCache(cacheUri(), uri)) return;
    const file = open(uri);
    if (file.exists) file.delete();
  };
}

/** Apaga tudo o que está na pasta de cache. Um arquivo preso não impede o resto da limpeza. */
export function clearCacheEntries(entries: CacheEntry[]): void {
  for (const entry of entries) {
    try {
      entry.delete();
    } catch {
      // Um arquivo preso não impede o resto da limpeza.
    }
  }
}

/** No aparelho: apaga a foto do cache. */
export const deviceRemoveFile: RemoveFile = cacheFileRemover(() => Paths.cache.uri, (uri) => new File(uri));

/** Na web (teste): libera o `blob:` da foto. A web não grava arquivo. */
export const webRemoveFile: RemoveFile = async (uri) => {
  if (uri.startsWith('blob:')) URL.revokeObjectURL(uri);
};

/**
 * Limpeza local (`wipeLocal`): apaga o que o aplicativo deixou na pasta de cache do aparelho, como o PDF da semana,
 * o JPEG reduzido das fotos e a cópia do seletor. A web não guarda arquivo.
 */
export async function clearCachedFiles(): Promise<void> {
  if (Platform.OS === 'web') return;
  clearCacheEntries(Paths.cache.list());
}

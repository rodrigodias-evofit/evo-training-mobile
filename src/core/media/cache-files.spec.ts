import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCachedFiles, deviceRemoveFile, insideCache } from './cache-files';

const fs = vi.hoisted(() => ({
  os: 'ios' as 'ios' | 'web',
  files: new Set<string>(),
  deleted: [] as string[],
  entries: [] as { name: string; fails?: boolean }[],
  cache: 'file:///data/aplicativo/cache/',
}));
const CACHE = fs.cache;

vi.mock('react-native', () => ({ Platform: { get OS() { return fs.os; } } }));
vi.mock('expo-file-system', () => ({
  File: class {
    constructor(readonly uri: string) {}
    get exists() { return fs.files.has(this.uri); }
    delete() { fs.files.delete(this.uri); fs.deleted.push(this.uri); }
  },
  Paths: {
    cache: {
      uri: fs.cache,
      list: () => fs.entries.map((entry) => ({
        delete: () => {
          if (entry.fails) throw new Error('preso');
          fs.deleted.push(entry.name);
        },
      })),
    },
  },
}));

beforeEach(() => {
  fs.os = 'ios';
  fs.files.clear();
  fs.deleted.length = 0;
  fs.entries.length = 0;
});

describe('fotos na pasta de cache', () => {
  it('apaga o JPEG reduzido e a cópia do seletor que estão no cache', async () => {
    const reduced = `${CACHE}ImageManipulator/reduzida.jpg`;
    const copy = `${CACHE}ImagePicker/copia.jpg`;
    fs.files.add(reduced).add(copy);
    await deviceRemoveFile(reduced);
    await deviceRemoveFile(copy);
    await deviceRemoveFile(copy); // já apagado: não falha
    expect(fs.deleted).toEqual([reduced, copy]);
    expect(fs.files.size).toBe(0);
  });

  it('nunca apaga fora do cache: foto da galeria, outra pasta, `..` ou endereço de outro esquema', async () => {
    const outside = [
      'file:///data/aplicativo/files/banco.db',
      'file:///DCIM/Camera/original.jpg',
      `${CACHE}../files/banco.db`,
      `${CACHE}ImagePicker/%2E%2E/%2E%2E/files/banco.db`,
      'content://media/external/images/1',
      'blob:http://localhost/123',
      CACHE,
    ];
    for (const uri of outside) fs.files.add(uri);
    for (const uri of outside) await deviceRemoveFile(uri);
    expect(fs.deleted).toEqual([]);
    expect(insideCache(CACHE.slice(0, -1), `${CACHE}ImagePicker/a.jpg`)).toBe(true);
    expect(insideCache(CACHE, `${CACHE}%E0%A4%A`)).toBe(false);
  });

  it('a limpeza local (wipeLocal) apaga tudo o que está no cache, inclusive as pastas das fotos; um item preso não para o resto', async () => {
    fs.entries.push({ name: 'semana.pdf' }, { name: 'ImageManipulator', fails: true }, { name: 'ImagePicker' }, { name: 'outro.jpg' });
    await clearCachedFiles();
    expect(fs.deleted).toEqual(['semana.pdf', 'ImagePicker', 'outro.jpg']);
  });

  it('na web não há arquivo para apagar', async () => {
    fs.os = 'web';
    fs.entries.push({ name: 'semana.pdf' });
    await clearCachedFiles();
    expect(fs.deleted).toEqual([]);
  });
});

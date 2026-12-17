import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExpoSqliteStore } from './expo-sqlite-store';
import { localStoreContract } from './local-store.contract';
import { MemoryStore } from './memory-store';
import { NodeSqliteStore } from './testing/node-sqlite-store';

const root = mkdtempSync(join(tmpdir(), 'evo-local-store-'));
const newDirectory = () => mkdtempSync(join(root, 'db-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

localStoreContract('MemoryStore', async () => new MemoryStore());
localStoreContract('node:sqlite', async () => new NodeSqliteStore(newDirectory()));

it('node:sqlite: cada usuário tem o próprio arquivo, e o nome não mostra o userId', async () => {
  const directory = newDirectory();
  const store = new NodeSqliteStore(directory);
  for (const userId of ['aluno-a', 'aluno-b']) await store.open(userId);
  await store.close();
  const files = readdirSync(directory);
  expect(files).toHaveLength(2);
  for (const file of files) expect(file).toMatch(/^evo_[0-9a-f]{16}\.db$/);
});

// Dublês: provam a ordem dos comandos e a recusa sem cifra. Não provam a cifra no aparelho (TP-8).
const device = vi.hoisted(() => ({ secure: new Map<string, string>(), log: [] as string[], opened: [] as string[], files: new Map<string, string>(), deleted: [] as string[], deleteFails: false, cipher: true, closed: 0 }));

vi.mock('expo-crypto', async () => {
  const { createHash, randomBytes } = await import('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    digestStringAsync: async (_: string, text: string) => createHash('sha256').update(text).digest('hex'),
    getRandomBytesAsync: async (n: number) => new Uint8Array(randomBytes(n)),
  };
});
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async (key: string) => device.secure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void device.secure.set(key, value),
}));
vi.mock('expo-sqlite', () => ({
  // `files` guarda com qual chave cada arquivo foi criado. Como no SQLCipher, outra chave não abre o arquivo.
  deleteDatabaseAsync: async (name: string) => {
    if (device.deleteFails) throw new Error('disco');
    if (!device.files.delete(name)) throw new Error(`Database '${name}' not found`);
    device.deleted.push(name);
  },
  openDatabaseAsync: async (name: string) => {
    device.opened.push(name);
    const db = new DatabaseSync(':memory:');
    let key = '';
    return {
      execAsync: async (sql: string) => {
        device.log.push(sql);
        if (sql.startsWith('PRAGMA key')) key = sql;
        else if ((device.files.get(name) ?? key) !== key) throw new Error('file is not a database');
        else device.files.set(name, key);
        db.exec(sql);
      },
      getFirstAsync: async () => (device.cipher ? { cipher_version: '4' } : null),
      runAsync: async (sql: string, params: string[]) => ({ lastInsertRowId: Number(db.prepare(sql).run(...params).lastInsertRowid) }),
      getAllAsync: async (sql: string, params: string[]) => db.prepare(sql).all(...params),
      closeAsync: async () => { device.closed += 1; db.close(); },
    };
  },
}));

describe('ExpoSqliteStore com dublês', () => {
  beforeEach(() => {
    device.secure.clear();
    device.files.clear();
    Object.assign(device, { log: [], opened: [], deleted: [], deleteFails: false, cipher: true, closed: 0 });
  });

  it('a chave de 32 bytes vem do armazenamento seguro, é uma por usuário e é o primeiro comando', async () => {
    const store = new ExpoSqliteStore();
    await store.open('aluno-a');
    const [key] = [...device.secure.values()];
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(device.log[0]).toBe(`PRAGMA key = "x'${key}'"`);
    await store.open('aluno-b');
    await store.open('aluno-a');
    await store.close();
    expect(new Set(device.secure.values()).size).toBe(2);
    expect(new Set(device.opened).size).toBe(2);
    expect(device.opened.join()).not.toContain('aluno');
  });

  it('banco restaurado sem a chave (aparelho novo): apaga o arquivo ilegível e recomeça, sem tocar no de outro aluno', async () => {
    const store = new ExpoSqliteStore();
    await store.open('aluno-b');
    await store.open('aluno-a');
    await store.close();
    const fileA = device.opened[1];
    const keyA = [...device.secure.keys()][1]!;
    device.secure.delete(keyA); // a chave é só do aparelho antigo e não vem na cópia de segurança
    await store.open('aluno-a');
    await store.put('k', 'v');
    expect(await store.get('k')).toBe('v');
    expect(device.deleted).toEqual([fileA]);
  });

  it('com a chave guardada, o arquivo nunca é apagado', async () => {
    const store = new ExpoSqliteStore();
    for (let i = 0; i < 3; i += 1) await store.open('aluno-a');
    expect(device.deleted).toEqual([]);
  });

  it('se o arquivo ilegível não puder ser apagado, a chave nova não é guardada e a próxima abertura tenta de novo', async () => {
    const store = new ExpoSqliteStore();
    await store.open('aluno-a');
    await store.close();
    device.secure.clear();
    device.deleteFails = true;
    await expect(store.open('aluno-a')).rejects.toThrow();
    expect(device.secure.size).toBe(0);
    device.deleteFails = false;
    await store.open('aluno-a');
    expect(device.deleted).toHaveLength(1);
  });

  it('sem SQLCipher, o banco não abre e nenhuma tabela é criada', async () => {
    device.cipher = false;
    const store = new ExpoSqliteStore();
    await expect(store.open('aluno-a')).rejects.toThrow('LOCAL_DB_NOT_ENCRYPTED');
    expect(device.log.join()).not.toContain('CREATE TABLE');
    expect(device.closed).toBe(1);
    await expect(store.put('k', 'v')).rejects.toThrow('LOCAL_STORE_CLOSED');
  });
});

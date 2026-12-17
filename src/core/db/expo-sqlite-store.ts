import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';
import { databaseName, SqlLocalStore, type SqlDriver } from './local-store';

const KEY_OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/**
 * Banco local do aparelho, cifrado com SQLCipher. Não roda no Node. O teste no aparelho (TP-8) está pendente.
 * No SDK 58 a opção `useSQLCipher` é do plugin em `app.json`, não do `openDatabaseAsync`.
 * Alternativa se o SQLCipher falhar: cifrar `payload` e `json` com AES-256-GCM e a mesma chave.
 */
export class ExpoSqliteStore extends SqlLocalStore {
  protected async connect(userId: string): Promise<SqlDriver> {
    const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, userId);
    const file = databaseName(hash);
    const keyHex = await loadOrCreateKey(`evo_db_key_${hash.slice(0, 16)}`, () => discardUnreadable(file));
    const db = await SQLite.openDatabaseAsync(file);
    try {
      await unlock(db, keyHex);
    } catch (error) {
      await db.closeAsync();
      throw error;
    }
    return {
      exec: (sql) => db.execAsync(sql),
      run: async (sql, params) => (await db.runAsync(sql, params)).lastInsertRowId,
      all: (sql, params) => db.getAllAsync(sql, params),
      close: () => db.closeAsync(),
    };
  }
}

async function unlock(db: SQLite.SQLiteDatabase, keyHex: string) {
  try {
    await db.execAsync(`PRAGMA key = "x'${keyHex}'"`);
  } catch {
    // O erro original pode trazer o comando com a chave. Por isso ele não segue adiante.
    throw new Error('LOCAL_DB_KEY_FAILED');
  }
  // Sem o SQLCipher compilado, o SQLite ignora `PRAGMA key` em silêncio e gravaria dado de saúde sem cifra.
  const row = await db.getFirstAsync<{ cipher_version?: string }>('PRAGMA cipher_version');
  if (!row?.cipher_version) throw new Error('LOCAL_DB_NOT_ENCRYPTED');
}

/**
 * Apaga um banco que ficou sem a chave. Acontece quando o arquivo vem na cópia de segurança para outro aparelho:
 * a chave não sai do aparelho antigo, então o arquivo é ilegível para sempre. Os dados voltam do servidor.
 */
async function discardUnreadable(file: string) {
  try {
    await SQLite.deleteDatabaseAsync(file);
  } catch (error) {
    // Na primeira entrada do aluno o arquivo não existe, e isso é normal.
    if (!/not found/i.test(String(error))) throw new Error('LOCAL_DB_DISCARD_FAILED');
  }
}

/** `beforeCreate` roda antes de guardar a chave nova: se falhar, a próxima abertura tenta de novo. */
async function loadOrCreateKey(name: string, beforeCreate: () => Promise<void>) {
  const saved = await SecureStore.getItemAsync(name, KEY_OPTIONS);
  if (saved !== null) {
    if (!/^[0-9a-f]{64}$/.test(saved)) throw new Error('LOCAL_DB_KEY_INVALID');
    return saved;
  }
  await beforeCreate();
  const bytes = await Crypto.getRandomBytesAsync(32);
  const keyHex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  await SecureStore.setItemAsync(name, keyHex, KEY_OPTIONS);
  return keyHex;
}

export interface OutboxItem {
  seq: number;
  entity: string;
  id: string;
  rev: number;
  payload: string; // JSON
  attempts: number;
  lastError: string | null;
  state: 'pending' | 'dead';
}
export type NewOutboxItem = Pick<OutboxItem, 'entity' | 'id' | 'rev' | 'payload'>;

export interface LocalStore {
  open(userId: string): Promise<void>; // um arquivo por usuário (nome com hash do userId)
  close(): Promise<void>;
  wipe(): Promise<void>; // só depois de outbox vazio ou confirmação do aluno
  get(key: string): Promise<string | null>; // tabela kv
  put(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
  getRows<T>(entity: string): Promise<{ id: string; rev: number; data: T }[]>;
  putRow(entity: string, id: string, rev: number, data: unknown): Promise<void>;
  delRow(entity: string, id: string): Promise<void>;
  /**
   * Transações esperam a vez, uma por uma. Duas regras para quem chama:
   * 1. Dentro de `fn`, não chame `transaction`, `open`, `close` nem `wipe`: a chamada esperaria para sempre.
   * 2. Uma escrita solta, feita enquanto `fn` roda, entra na mesma transação e some se ela for desfeita.
   *    Grave dado do aluno sempre dentro de `transaction`.
   */
  transaction<T>(fn: () => Promise<T>): Promise<T>;
  outbox: {
    push(item: NewOutboxItem): Promise<number>; // devolve seq crescente
    peek(limit: number): Promise<OutboxItem[]>; // só state='pending', por seq
    ack(seqs: number[]): Promise<void>; // remove da fila
    markDead(seq: number, error: string): Promise<void>;
    bumpAttempt(seq: number, error: string): Promise<void>;
    count(): Promise<number>; // pendentes
  };
}

/** Executa um trabalho por vez, na ordem de chegada. Um erro não trava os seguintes. */
export function serialQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const run = tail.then(job);
    tail = run.catch(() => undefined);
    return run;
  };
}

/** Nome do arquivo do usuário. Recebe o SHA-256 em hexadecimal, para o `userId` não aparecer no aparelho. */
export const databaseName = (userHashHex: string) => `evo_${userHashHex.slice(0, 16)}.db`;

export type SqlValue = string | number | null;

export interface SqlDriver {
  exec(sql: string): Promise<void>;
  run(sql: string, params: SqlValue[]): Promise<number>; // devolve o último rowid inserido
  all<T>(sql: string, params: SqlValue[]): Promise<T[]>;
  close(): Promise<void>;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS rows (
    entity TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL, json TEXT NOT NULL,
    PRIMARY KEY (entity, id)
  );
  CREATE TABLE IF NOT EXISTS outbox (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL,
    payload TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT,
    state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'dead'))
  );
`;

/**
 * Todo o SQL do banco local. O aparelho (`expo-sqlite`) e o teste (`node:sqlite`) usam esta mesma classe
 * e só trocam a conexão. Assim o teste de contrato prova o SQL que vai para o aparelho.
 */
export abstract class SqlLocalStore implements LocalStore {
  private driver: SqlDriver | null = null;
  private readonly exclusive = serialQueue();

  /** Abre a conexão com o arquivo do usuário, já decifrada quando houver cifra. */
  protected abstract connect(userId: string): Promise<SqlDriver>;

  open(userId: string) {
    return this.exclusive(async () => {
      if (!userId) throw new Error('LOCAL_STORE_USER_REQUIRED');
      await this.disconnect();
      const driver = await this.connect(userId);
      try {
        await driver.exec(SCHEMA);
      } catch (error) {
        await driver.close();
        throw error;
      }
      this.driver = driver;
    });
  }

  close() {
    return this.exclusive(() => this.disconnect());
  }

  wipe() {
    return this.transaction(() => this.db().exec('DELETE FROM kv; DELETE FROM rows; DELETE FROM outbox;'));
  }

  async get(key: string) {
    const [row] = await this.db().all<{ value: string }>('SELECT value FROM kv WHERE key = ?', [key]);
    return row?.value ?? null;
  }

  async put(key: string, value: string) {
    await this.db().run('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, value]);
  }

  async del(key: string) {
    await this.db().run('DELETE FROM kv WHERE key = ?', [key]);
  }

  async getRows<T>(entity: string) {
    const rows = await this.db().all<{ id: string; rev: number; json: string }>('SELECT id, rev, json FROM rows WHERE entity = ? ORDER BY id', [entity]);
    return rows.map(({ id, rev, json }) => ({ id, rev, data: JSON.parse(json) as T }));
  }

  async putRow(entity: string, id: string, rev: number, data: unknown) {
    await this.db().run(
      'INSERT INTO rows (entity, id, rev, json) VALUES (?, ?, ?, ?) ON CONFLICT (entity, id) DO UPDATE SET rev = excluded.rev, json = excluded.json',
      [entity, id, rev, JSON.stringify(data)],
    );
  }

  async delRow(entity: string, id: string) {
    await this.db().run('DELETE FROM rows WHERE entity = ? AND id = ?', [entity, id]);
  }

  transaction<T>(fn: () => Promise<T>) {
    return this.exclusive(async () => {
      const db = this.db();
      await db.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn();
        await db.exec('COMMIT');
        return result;
      } catch (error) {
        await db.exec('ROLLBACK');
        throw error;
      }
    });
  }

  readonly outbox: LocalStore['outbox'] = {
    push: ({ entity, id, rev, payload }) =>
      this.db().run('INSERT INTO outbox (entity, id, rev, payload) VALUES (?, ?, ?, ?)', [entity, id, rev, payload]),
    peek: (limit) =>
      this.db().all<OutboxItem>(
        "SELECT seq, entity, id, rev, payload, attempts, last_error AS lastError, state FROM outbox WHERE state = 'pending' ORDER BY seq LIMIT ?",
        [limit],
      ),
    ack: async (seqs) => {
      if (seqs.length === 0) return;
      await this.db().run(`DELETE FROM outbox WHERE seq IN (${seqs.map(() => '?').join(', ')})`, seqs);
    },
    markDead: async (seq, error) => {
      await this.db().run("UPDATE outbox SET state = 'dead', last_error = ? WHERE seq = ?", [error, seq]);
    },
    bumpAttempt: async (seq, error) => {
      await this.db().run('UPDATE outbox SET attempts = attempts + 1, last_error = ? WHERE seq = ?', [error, seq]);
    },
    count: async () => {
      const [row] = await this.db().all<{ n: number }>("SELECT count(*) AS n FROM outbox WHERE state = 'pending'", []);
      return row?.n ?? 0;
    },
  };

  private db(): SqlDriver {
    if (!this.driver) throw new Error('LOCAL_STORE_CLOSED');
    return this.driver;
  }

  private async disconnect() {
    const driver = this.driver;
    this.driver = null;
    await driver?.close();
  }
}

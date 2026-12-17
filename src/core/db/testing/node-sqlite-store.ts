import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { databaseName, SqlLocalStore, type SqlDriver } from '../local-store';

/** Só para teste: o mesmo SQL do aparelho sobre o `node:sqlite`, sem cifra. */
export class NodeSqliteStore extends SqlLocalStore {
  constructor(private readonly directory: string) {
    super();
  }

  protected async connect(userId: string): Promise<SqlDriver> {
    const hash = createHash('sha256').update(userId).digest('hex');
    const db = new DatabaseSync(join(this.directory, databaseName(hash)));
    return {
      exec: async (sql) => db.exec(sql),
      run: async (sql, params) => Number(db.prepare(sql).run(...params).lastInsertRowid),
      all: async <T>(sql: string, params: (string | number | null)[]) => db.prepare(sql).all(...params) as T[],
      close: async () => db.close(),
    };
  }
}

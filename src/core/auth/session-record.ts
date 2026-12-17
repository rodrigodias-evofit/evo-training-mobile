/**
 * Diz de quem é a sessão deste aparelho. O aplicativo precisa do `userId` para abrir o banco local sem internet.
 * Não guarda o token: ele fica só no `TokenVault`.
 */
export interface SessionRecord {
  userId: string;
  /** A API já disse que a sessão acabou. Sem esta marca, o aluno voltaria a entrar ao abrir o aplicativo sem internet. */
  ended: boolean;
}

export interface SessionRecordStore {
  get(): Promise<SessionRecord | null>;
  set(record: SessionRecord): Promise<void>;
  clear(): Promise<void>;
}

/** Para o teste e para a exportação web, que também é só de teste. */
export class MemorySessionRecord implements SessionRecordStore {
  private record: SessionRecord | null = null;

  async get() {
    return this.record;
  }

  async set(record: SessionRecord) {
    this.record = record;
  }

  async clear() {
    this.record = null;
  }
}

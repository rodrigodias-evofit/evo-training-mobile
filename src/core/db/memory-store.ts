import { serialQueue, type LocalStore, type OutboxItem } from './local-store';

interface Data {
  kv: Map<string, string>;
  rows: Map<string, { entity: string; id: string; rev: number; json: string }>;
  outbox: OutboxItem[];
  lastSeq: number;
}

const emptyData = (): Data => ({ kv: new Map(), rows: new Map(), outbox: [], lastSeq: 0 });
const rowKey = (entity: string, id: string) => JSON.stringify([entity, id]);

/** Banco local em memória, para teste e para a exportação web. Guarda um conjunto de dados por usuário. */
export class MemoryStore implements LocalStore {
  private readonly users = new Map<string, Data>();
  private readonly exclusive = serialQueue();
  private userId: string | null = null;

  open(userId: string) {
    return this.exclusive(async () => {
      if (!userId) throw new Error('LOCAL_STORE_USER_REQUIRED');
      if (!this.users.has(userId)) this.users.set(userId, emptyData());
      this.userId = userId;
    });
  }

  close() {
    return this.exclusive(async () => {
      this.userId = null;
    });
  }

  wipe() {
    return this.transaction(async () => {
      const data = this.data();
      data.kv.clear();
      data.rows.clear();
      data.outbox = [];
    });
  }

  async get(key: string) {
    return this.data().kv.get(key) ?? null;
  }

  async put(key: string, value: string) {
    this.data().kv.set(key, value);
  }

  async del(key: string) {
    this.data().kv.delete(key);
  }

  async getRows<T>(entity: string) {
    return [...this.data().rows.values()]
      .filter((row) => row.entity === entity)
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map(({ id, rev, json }) => ({ id, rev, data: JSON.parse(json) as T }));
  }

  async putRow(entity: string, id: string, rev: number, data: unknown) {
    this.data().rows.set(rowKey(entity, id), { entity, id, rev, json: JSON.stringify(data) });
  }

  async delRow(entity: string, id: string) {
    this.data().rows.delete(rowKey(entity, id));
  }

  transaction<T>(fn: () => Promise<T>) {
    return this.exclusive(async () => {
      const userId = this.userId;
      const before = structuredClone(this.data());
      try {
        return await fn();
      } catch (error) {
        if (userId !== null) this.users.set(userId, before);
        throw error;
      }
    });
  }

  readonly outbox: LocalStore['outbox'] = {
    push: async ({ entity, id, rev, payload }) => {
      const data = this.data();
      data.lastSeq += 1;
      data.outbox.push({ seq: data.lastSeq, entity, id, rev, payload, attempts: 0, lastError: null, state: 'pending' });
      return data.lastSeq;
    },
    peek: async (limit) =>
      this.data()
        .outbox.filter((item) => item.state === 'pending')
        .slice(0, limit)
        .map((item) => ({ ...item })),
    ack: async (seqs) => {
      const data = this.data();
      data.outbox = data.outbox.filter((item) => !seqs.includes(item.seq));
    },
    markDead: async (seq, error) => this.patch(seq, () => ({ state: 'dead', lastError: error })),
    bumpAttempt: async (seq, error) => this.patch(seq, (item) => ({ attempts: item.attempts + 1, lastError: error })),
    count: async () => this.data().outbox.filter((item) => item.state === 'pending').length,
  };

  private patch(seq: number, change: (item: OutboxItem) => Partial<OutboxItem>) {
    const item = this.data().outbox.find((candidate) => candidate.seq === seq);
    if (item) Object.assign(item, change(item));
  }

  private data(): Data {
    const data = this.userId === null ? undefined : this.users.get(this.userId);
    if (!data) throw new Error('LOCAL_STORE_CLOSED');
    return data;
  }
}

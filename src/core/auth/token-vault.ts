export interface TokenVault {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
}

/** Guarda o token só na memória do processo. Serve ao teste e à exportação web, que também é só de teste. */
export class MemoryVault implements TokenVault {
  #token: string | null = null;

  async get() {
    return this.#token;
  }

  async set(token: string) {
    this.#token = token;
  }

  async clear() {
    this.#token = null;
  }
}

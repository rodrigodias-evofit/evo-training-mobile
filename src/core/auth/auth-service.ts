import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import type { LocalStore } from '@/core/db/local-store';
import { ownerOnLogin } from '@/core/sync/store-factory';
import type { SessionRecord, SessionRecordStore } from './session-record';
import type { Me, SessionState } from './session-state';
import type { TokenVault } from './token-vault';

export interface AuthDeps {
  client: ApiClient;
  vault: TokenVault;
  record: SessionRecordStore;
  store: LocalStore;
  /** Nome do aparelho na lista de aparelhos. Até 80 caracteres. */
  deviceLabel?: string;
}

export type LoginResult =
  | { ok: true }
  | { ok: false; reason: 'invalid' | 'limited'; retryAfterSec: number | null }
  | { ok: false; reason: 'notAthlete' }
  /** O aparelho guarda registros de outra conta e a pessoa não aceitou apagá-los. Nada foi apagado nem enviado. */
  | { ok: false; reason: 'cancelled' }
  | { ok: false; reason: 'failed' };

/** Pergunta à pessoa se pode apagar os registros de outra conta guardados neste aparelho. */
export type ConfirmOtherAccount = () => Promise<boolean>;

/** O que a pessoa preenche para aceitar o convite. `token` é o código do convite: ele só passa pela memória. */
export type InviteAnswer = Omit<components['schemas']['InviteAcceptRequest'], 'client' | 'deviceLabel' | 'deviceId'>;

export type AcceptResult =
  | { ok: true }
  /** A API criou a conta, mas o aplicativo não entrou nela. O convite já foi usado: a pessoa entra pelo login. */
  | { ok: false; reason: 'created' }
  /** Há outra conta conectada neste aparelho. Nada foi enviado. */
  | { ok: false; reason: 'otherAccount' }
  | { ok: false; reason: 'refused'; status: number; code: string | null; retryAfterSec: number | null }
  | { ok: false; reason: 'offline' }
  | { ok: false; reason: 'failed' };

/** Chave `kv` do banco local com a última resposta de `GET /v1/me`. */
export const ME_KEY = 'me';

/** Quanto a abertura espera a API antes de usar a cópia local, e antes de desistir quando não há cópia. */
export const WAIT_WITH_COPY_MS = 1_500;
export const WAIT_WITHOUT_COPY_MS = 10_000;

/** Só estes códigos encerram a sessão. Um 401 de outra origem, como a rede do ginásio, não encerra. */
const SESSION_OVER = new Set(['AUTH_REQUIRED', 'AUTH_SESSION_REVOKED']);

const ignore = () => undefined;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Dono da sessão no aparelho. Regras:
 * - Só a API encerra uma sessão. Falta de rede e erro do servidor mantêm o aluno dentro, com a cópia local.
 * - Sessão encerrada pela API não apaga o banco local nem o vault: pode haver registro ainda não enviado.
 * - O banco local é um por usuário. Quem entra abre o próprio banco antes de qualquer tela.
 */
export class AuthService {
  private state: SessionState = { status: 'checking' };
  private readonly listeners = new Set<() => void>();
  private userId: string | null = null;
  /** Sobe a cada troca de sessão. Uma resposta pedida na época anterior não vale mais. */
  private epoch = 0;
  private restoring: Promise<void> | null = null;

  constructor(private readonly d: AuthDeps) {
    d.client.use({
      onResponse: async ({ request, response }) => {
        if (response.status === 401 && (await this.isSessionOver(request, response))) await this.end();
      },
    });
  }

  readonly getState = () => this.state;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  async login(email: string, password: string, confirmOther?: ConfirmOtherAccount): Promise<LoginResult> {
    try {
      const { data, error, response } = await this.d.client.POST('/v1/auth/login', {
        body: { email, password, client: 'mobile', deviceLabel: this.d.deviceLabel },
      });
      if (data) return await this.enter(data, confirmOther);
      if (response.status !== 401 && response.status !== 429) return { ok: false, reason: 'failed' };
      return { ok: false, reason: response.status === 401 ? 'invalid' : 'limited', retryAfterSec: error?.error?.retryAfterSec ?? null };
    } catch {
      return { ok: false, reason: 'failed' }; // sem rede, ou resposta que não é da API
    }
  }

  /** Cria a conta do convite e entra nela. Com outra conta conectada, recusa sem chamar a API: o convite continua valendo. */
  async acceptInvite(answer: InviteAnswer): Promise<AcceptResult> {
    if (this.state.status === 'signedIn' || this.state.status === 'unavailable') return { ok: false, reason: 'otherAccount' };
    const epoch = this.epoch;
    try {
      const { data, error, response } = await this.d.client.POST('/v1/auth/invites/accept', {
        body: { ...answer, client: 'mobile', deviceLabel: this.d.deviceLabel },
      });
      if (data?.token && data.user?.id) {
        if (epoch === this.epoch) return (await this.enter(data)).ok ? { ok: true } : { ok: false, reason: 'created' };
        void this.revoke(data.token); // outra conta entrou durante a espera: ela continua conectada
        return { ok: false, reason: 'created' };
      }
      if (response.ok) return { ok: false, reason: 'failed' }; // a resposta não é da API
      return { ok: false, reason: 'refused', status: response.status, code: error?.error?.code ?? null, retryAfterSec: error?.error?.retryAfterSec ?? null };
    } catch (error) {
      return { ok: false, reason: error instanceof SyntaxError ? 'failed' : 'offline' }; // `SyntaxError`: a resposta não é da API
    }
  }

  /** Esquece a sessão neste aparelho, mesmo sem internet. Os registros do aluno ficam no banco local dele. */
  async logout(): Promise<void> {
    this.epoch += 1;
    const token = await this.d.vault.get().catch(() => null);
    await this.d.record.clear();
    await this.d.vault.clear();
    if (token) void this.revoke(token);
    await this.d.store.transaction(() => this.d.store.del(ME_KEY)).catch(ignore);
    await this.d.store.close().catch(ignore);
    this.userId = null;
    this.set({ status: 'signedOut', ended: false });
  }

  /** Decide o estado na abertura do aplicativo. Chamadas simultâneas usam a mesma execução. */
  restore(): Promise<void> {
    this.restoring ??= this.runRestore().finally(() => {
      this.restoring = null;
    });
    return this.restoring;
  }

  /** Lê o usuário na API. Devolve `false`, sem mudar o estado, quando a API não confirma a sessão. */
  async me(): Promise<boolean> {
    const epoch = this.epoch;
    const me = await this.fetchMe();
    if (!me || epoch !== this.epoch) return false;
    if (me.user.id !== this.userId) {
      await this.end();
      return false;
    }
    await this.saveCopy(me).catch(ignore); // a resposta da API vale mesmo se o aparelho não gravar a cópia
    if (epoch !== this.epoch) return false;
    this.set({ status: 'signedIn', me });
    return true;
  }

  private async enter({ token, user }: components['schemas']['LoginResponse'], confirmOther?: ConfirmOtherAccount): Promise<LoginResult> {
    let result: LoginResult = { ok: false, reason: 'failed' };
    this.epoch += 1;
    const epoch = this.epoch;
    try {
      // Antes de o token novo entrar no cofre: o banco do aluno anterior pode guardar registros não enviados.
      if (!(await this.previousOwnerAgrees(user.id, confirmOther)) || epoch !== this.epoch) {
        void this.revoke(token); // o token novo não fica no aparelho e não envia nenhum registro
        return { ok: false, reason: 'cancelled' };
      }
      // Ordem obrigatória: com o token novo no vault, o registro do usuário anterior já não existe.
      // Se o aplicativo morrer no meio, ele abre no login, e nunca no banco do usuário anterior.
      await this.d.record.clear();
      await this.d.vault.set(token);
      const me = await this.fetchMe();
      if (me?.user.id === user.id) {
        if (me.roles.athlete) {
          await this.d.store.open(user.id);
          await this.saveCopy(me);
          await this.d.record.set({ userId: user.id, ended: false });
          this.userId = user.id;
          this.set({ status: 'signedIn', me });
          return { ok: true };
        }
        result = { ok: false, reason: 'notAthlete' }; // o aplicativo é só do aluno
      }
    } catch {
      // o aparelho recusou a gravação
    }
    await this.d.vault.clear().catch(ignore);
    void this.revoke(token);
    return result;
  }

  /**
   * Quem entra num aparelho em que outra conta deixou o banco (sessão encerrada pela API, sem "Sair da conta").
   * `same` e `empty`: segue sem perguntar. `other`: pergunta; só com "sim" o banco da outra conta é apagado.
   * Sem resposta (`confirmOther` ausente), a entrada é cancelada e nada é apagado.
   */
  private async previousOwnerAgrees(userId: string, confirmOther?: ConfirmOtherAccount): Promise<boolean> {
    const previous = await this.d.record.get().catch(() => null);
    if (!previous || previous.userId === userId) return true;
    await this.d.store.open(previous.userId);
    try {
      if ((await ownerOnLogin(this.d.store, userId)) !== 'other') return true;
      if (!(await (confirmOther?.() ?? Promise.resolve(false)).catch(() => false))) return false;
      await this.d.store.wipe();
      return true;
    } finally {
      await this.d.store.close().catch(ignore);
    }
  }

  private async runRestore() {
    this.epoch += 1;
    const epoch = this.epoch;
    this.set({ status: 'checking' });

    let token: string | null = null;
    let record: SessionRecord | null = null;
    try {
      token = await this.d.vault.get();
      record = await this.d.record.get();
    } catch {
      // Se o cofre falhar, o aluno entra de novo.
    }
    if (!token || !record || record.ended) return this.set({ status: 'signedOut', ended: record?.ended ?? false });

    this.userId = record.userId;
    let copy: Me | null;
    try {
      await this.d.store.open(record.userId);
      copy = await this.readCopy(record.userId);
    } catch {
      return this.set({ status: 'unavailable' });
    }
    await Promise.race([this.me(), wait(copy ? WAIT_WITH_COPY_MS : WAIT_WITHOUT_COPY_MS)]);
    if (epoch === this.epoch && this.state.status === 'checking') {
      this.set(copy ? { status: 'signedIn', me: copy } : { status: 'unavailable' });
    }
  }

  /** A API encerrou a sessão. Nada é apagado, e o banco fica aberto: uma gravação em curso precisa terminar. */
  private async end() {
    this.epoch += 1;
    this.set({ status: 'signedOut', ended: true });
    if (this.userId) await this.d.record.set({ userId: this.userId, ended: true }).catch(ignore);
  }

  private async isSessionOver(request: Request, response: Response) {
    const body = (await response.clone().json().catch(() => null)) as { error?: { code?: string } } | null;
    if (!SESSION_OVER.has(body?.error?.code ?? '')) return false;
    // Uma resposta atrasada, pedida com o token anterior, não derruba a sessão atual.
    const token = await this.d.vault.get().catch(() => null);
    return token !== null && request.headers.get('Authorization') === `Bearer ${token}`;
  }

  private async fetchMe(): Promise<Me | null> {
    try {
      const { data } = await this.d.client.GET('/v1/me');
      return data?.user?.id && Array.isArray(data.termsPending) ? data : null;
    } catch {
      return null;
    }
  }

  /** Avisa a API que o token acabou. Sem internet, o aviso se perde, mas o token já saiu do aparelho. */
  private revoke(token: string) {
    return this.d.client.POST('/v1/auth/logout', { headers: { Authorization: `Bearer ${token}` } }).catch(ignore);
  }

  private saveCopy(me: Me) {
    return this.d.store.transaction(() => this.d.store.put(ME_KEY, JSON.stringify(me)));
  }

  private async readCopy(userId: string): Promise<Me | null> {
    const text = await this.d.store.get(ME_KEY);
    const me = text === null ? null : (JSON.parse(text) as Me);
    return me?.user.id === userId ? me : null;
  }

  private set(state: SessionState) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }
}

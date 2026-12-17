import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { call, type Answer } from '@/components/request';
import type { LocalStore } from '@/core/db/local-store';

export type CurrentWeek = components['schemas']['AthleteCurrentWeekResponse'];
export type AthleteWeek = components['schemas']['AthleteWeekDto'];
export type AthleteDay = components['schemas']['AthleteDayDto'];
export type AthleteBlock = components['schemas']['AthleteBlockDto'];
export type AthleteItem = components['schemas']['AthleteItemDto'];

/** Chaves `kv` do banco local do aluno. */
export const WEEK_KEY = 'week.current';
export const READ_VERSION_KEY = 'week.readVersion';
/** Muda quando o formato da cópia muda. Uma cópia de outro formato não é lida. */
const COPY_FORMAT = 1;

interface Copy {
  format: number;
  userId: string;
  week: CurrentWeek;
}

/** De onde a tela lê a semana. A HIST-ET-019 pode trocar a origem pelo pacote sem internet sem mudar as telas. */
export interface WeekSource {
  fetchWeek(): Promise<Answer<CurrentWeek>>;
  /** Última semana que a API mandou para este aluno neste aparelho. */
  readCopy(): Promise<CurrentWeek | null>;
  saveCopy(week: CurrentWeek): Promise<void>;
  /** Identificador da versão cujo aviso de republicação o aluno já leu. */
  readVersion(): Promise<string | null>;
  markRead(versionId: string): Promise<void>;
  /** Marca de 1RM em kg por exercício. Nulo quando a API não respondeu. */
  fetchMarks(): Promise<ReadonlyMap<string, number> | null>;
}

export interface WeekSourceDeps {
  client: ApiClient;
  store: LocalStore;
  userId: string;
  /** Diz se este aluno ainda é o da sessão. Precisa ser estável. */
  isCurrentUser: (userId: string) => boolean;
}

export function createWeekSource({ client, store, userId, isCurrentUser }: WeekSourceDeps): WeekSource {
  /**
   * O banco aberto é o do aluno da sessão, e ele pode trocar enquanto uma resposta viaja.
   * A conferência roda dentro da transação, que espera a vez junto com `open` e `close`:
   * o que é de um aluno nunca entra no banco de outro. Falha do banco não derruba a tela.
   */
  const own = <T,>(fn: () => Promise<T>, otherwise: T): Promise<T> =>
    store.transaction(async () => (isCurrentUser(userId) ? fn() : otherwise)).catch(() => otherwise);

  return {
    fetchWeek: () => call(client.GET('/v1/athletes/me/weeks/current'), 200),
    readCopy: () => own(async () => {
      const text = await store.get(WEEK_KEY);
      const copy = text === null ? null : (JSON.parse(text) as Copy);
      return copy?.format === COPY_FORMAT && copy.userId === userId ? copy.week : null;
    }, null),
    saveCopy: (week) => own(() => store.put(WEEK_KEY, JSON.stringify({ format: COPY_FORMAT, userId, week } satisfies Copy)), undefined),
    readVersion: () => own(() => store.get(READ_VERSION_KEY), null),
    markRead: (versionId) => own(() => store.put(READ_VERSION_KEY, versionId), undefined),
    fetchMarks: async () => {
      const answer = await call(client.GET('/v1/athletes/{athleteId}/marks', { params: { path: { athleteId: 'me' } } }), 200);
      return answer.ok ? new Map(answer.data.marks.map(({ exerciseId, oneRmKg }) => [exerciseId, oneRmKg])) : null;
    },
  };
}

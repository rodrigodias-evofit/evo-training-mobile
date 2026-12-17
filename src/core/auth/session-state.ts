import type { components } from '@/api/schema';

export type Me = components['schemas']['MeResponse'];

export type SessionState =
  | { status: 'checking' }
  /** Há sessão, mas o aparelho não abriu o banco, ou a API não respondeu e não há cópia local. Os termos são desconhecidos. */
  | { status: 'unavailable' }
  | { status: 'signedOut'; ended: boolean } // `ended`: a API encerrou a sessão
  | { status: 'signedIn'; me: Me };

/** `public`: login e telas sem sessão. `terms`: só a tela de termos. `app`: todo o resto. */
export type Area = 'public' | 'terms' | 'app';

const ENTRY = { public: '/login', terms: '/terms', app: '/hoje' } as const;

/** Para onde mandar quem está na área errada; `null` quando a pessoa pode ficar. */
export function redirectFor(session: Extract<SessionState, { status: 'signedIn' | 'signedOut' }>, area: Area) {
  const allowed: Area = session.status === 'signedOut' ? 'public' : session.me.termsPending.length > 0 ? 'terms' : 'app';
  return allowed === area ? null : ENTRY[allowed];
}

import { Redirect } from 'expo-router';
import type { ReactNode } from 'react';
import { StateError, StateLoading } from '@/components/states';
import { auth, redirectFor, useSession, type Area } from '@/core/auth';

/** Guarda de rota. Só mostra a área que a sessão permite; com termo pendente, só a tela de termos. */
export function SessionGate({ area, children }: { area: Area; children: ReactNode }) {
  const session = useSession();
  if (session.status === 'checking') return <StateLoading />;
  if (session.status === 'unavailable') return <StateError onRetry={() => void auth.restore()} />;
  const target = redirectFor(session, area);
  return target ? <Redirect href={target} /> : children;
}

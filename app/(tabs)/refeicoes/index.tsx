import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { api } from '@/core/api';
import { useSession } from '@/core/auth';
import { useSync } from '@/core/sync/sync-provider';
import { MealsDay } from '@/features/meals/day-summary';

export default function MealsRoute() {
  const router = useRouter();
  const session = useSession();
  const sync = useSync();
  const refresh = sync?.refresh;
  const engine = sync?.engine;
  // Ao abrir a aba, o pacote é lido de novo: a autorização pode ter mudado na tela de autorizações.
  // Depois, o envio roda uma vez (sem forçar o recuo): a refeição retida sai logo depois do novo aceite.
  useFocusEffect(useCallback(() => void refresh?.().then(() => engine?.flush()).catch(() => undefined), [refresh, engine]));
  const isAthlete = session.status === 'signedIn' && session.me.user.roles.athlete;
  return (
    <MealsDay
      client={api}
      isAthlete={isAthlete}
      onAdd={() => router.push('/refeicoes/nova')}
      onOpen={(mealId) => router.push(`/refeicoes/${mealId}`)}
      onConsent={() => router.push('/perfil/autorizacoes/health_diary')}
      onLater={() => router.navigate('/hoje')}
      onOpenPending={() => router.push('/hoje/pending')}
    />
  );
}

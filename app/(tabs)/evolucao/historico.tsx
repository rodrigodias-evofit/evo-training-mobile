import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { api } from '@/core/api';
import { useSession } from '@/core/auth';
import { useSync } from '@/core/sync/sync-provider';
import { HistoryScreen } from '@/features/body/measurements/evolution-screens';

export default function MeasurementHistoryRoute() {
  const router = useRouter();
  const session = useSession();
  const sync = useSync();
  const refresh = sync?.refresh;
  useFocusEffect(useCallback(() => void refresh?.().catch(() => undefined), [refresh]));
  const isAthlete = session.status === 'signedIn' && session.me.user.roles.athlete;
  return (
    <HistoryScreen
      client={api}
      isAthlete={isAthlete}
      onEdit={(id) => router.push({ pathname: '/evolucao/nova', params: { id } })}
      onAdd={() => router.push('/evolucao/nova')}
      onConsent={() => router.push('/perfil/autorizacoes/health_diary')}
      onOpenPending={() => router.push('/hoje/pending')}
    />
  );
}

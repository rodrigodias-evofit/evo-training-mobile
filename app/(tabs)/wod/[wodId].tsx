import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { api } from '@/core/api';
import { auth } from '@/core/auth';
import { createWodApi, WodDetailScreen } from '@/features/wod';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export default function WodDetailRoute() {
  const router = useRouter();
  const { wodId } = useLocalSearchParams<{ wodId: string }>();
  const wodApi = useMemo(() => createWodApi(api), []);
  if (!UUID.test(wodId)) return <Redirect href="/wod" />;
  return (
    <WodDetailScreen
      api={wodApi}
      wodId={wodId}
      onConsent={() => void auth.me()}
      onOpenPending={() => router.push('/hoje/pending')}
      onOpenSheet={() => router.push('/perfil/ficha')}
    />
  );
}

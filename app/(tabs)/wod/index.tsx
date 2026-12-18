import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { api } from '@/core/api';
import { auth } from '@/core/auth';
import { createWodApi, WodListScreen } from '@/features/wod';

export default function WodListRoute() {
  const router = useRouter();
  const wodApi = useMemo(() => createWodApi(api), []);
  return (
    <WodListScreen
      api={wodApi}
      onConsent={() => void auth.me()}
      onOpenPending={() => router.push('/hoje/pending')}
      onOpen={(wodId) => router.push(`/wod/${wodId}`)}
    />
  );
}

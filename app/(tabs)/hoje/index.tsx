import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { api } from '@/core/api';
import { createPdfApi } from '@/core/api/pdf-api';
import { auth } from '@/core/auth';
import { TodayTraining, useRefreshOnFocus } from '@/features/training';

export default function TodayRoute() {
  const router = useRouter();
  const pdf = useMemo(() => createPdfApi(api), []);
  useRefreshOnFocus();
  return (
    <TodayTraining
      pdf={pdf}
      onConsent={() => void auth.me()}
      onOpenPending={() => router.push('/hoje/pending')}
      onStart={(dayIndex) => router.push(`/hoje/${dayIndex}`)}
    />
  );
}

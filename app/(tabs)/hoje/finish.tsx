import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { FinishForm } from '@/features/training';

export default function FinishRoute() {
  const router = useRouter();
  const { sessao } = useLocalSearchParams<{ sessao?: string }>();
  if (!sessao) return <Redirect href="/hoje" />;
  return <FinishForm sessionId={sessao} onDone={() => router.dismissTo('/hoje')} />;
}

import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { PainForm } from '@/features/training';

export default function PainRoute() {
  const router = useRouter();
  const { sessao, exercicio } = useLocalSearchParams<{ sessao?: string; exercicio?: string }>();
  if (!sessao || !exercicio) return <Redirect href="/hoje" />;
  return <PainForm sessionId={sessao} exerciseId={exercicio} onClose={() => (router.canGoBack() ? router.back() : router.replace('/hoje'))} />;
}

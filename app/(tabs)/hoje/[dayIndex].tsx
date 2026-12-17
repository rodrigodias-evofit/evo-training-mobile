import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { auth } from '@/core/auth';
import { TrainDay } from '@/features/training';

export default function TrainDayRoute() {
  const router = useRouter();
  const { dayIndex } = useLocalSearchParams<{ dayIndex: string }>();
  if (!/^[1-7]$/.test(dayIndex)) return <Redirect href="/hoje" />;
  return (
    <TrainDay
      dayIndex={Number(dayIndex)}
      onConsent={() => void auth.me()}
      onOpenPending={() => router.push('/hoje/pending')}
      onFinish={(sessionId) => router.push({ pathname: '/hoje/finish', params: { sessao: sessionId } })}
      onPain={(sessionId, exerciseId) => router.push({ pathname: '/hoje/pain', params: { sessao: sessionId, exercicio: exerciseId } })}
    />
  );
}

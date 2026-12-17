import { Redirect, useLocalSearchParams } from 'expo-router';
import { auth } from '@/core/auth';
import { DayScreen, useRefreshOnFocus } from '@/features/training';

export default function DayRoute() {
  const { dayIndex, semana } = useLocalSearchParams<{ dayIndex: string; semana?: string }>();
  useRefreshOnFocus();
  if (!/^[1-7]$/.test(dayIndex)) return <Redirect href="/semana" />;
  return <DayScreen dayIndex={Number(dayIndex)} which={semana === 'proxima' ? 'next' : 'current'} onConsent={() => void auth.me()} />;
}

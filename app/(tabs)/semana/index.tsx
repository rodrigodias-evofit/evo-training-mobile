import { useRouter } from 'expo-router';
import { auth } from '@/core/auth';
import { useRefreshOnFocus, WeekScreen } from '@/features/training';

export default function WeekRoute() {
  const router = useRouter();
  useRefreshOnFocus();
  return (
    <WeekScreen
      onConsent={() => void auth.me()}
      onOpenDay={(dayIndex, which) => router.push(which === 'next' ? `/semana/${dayIndex}?semana=proxima` : `/semana/${dayIndex}`)}
    />
  );
}

import { auth } from '@/core/auth';
import { TodayScreen, useRefreshOnFocus } from '@/features/training';

export default function TodayRoute() {
  useRefreshOnFocus();
  return <TodayScreen onConsent={() => void auth.me()} />;
}

import { api } from '@/core/api';
import { auth } from '@/core/auth';
import { MarksScreen } from '@/features/profile';

export default function MarksRoute() {
  return <MarksScreen client={api} onConsent={() => void auth.me()} />;
}

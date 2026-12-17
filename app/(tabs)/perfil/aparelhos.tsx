import { api } from '@/core/api';
import { auth } from '@/core/auth';
import { DevicesScreen } from '@/features/settings';

export default function DevicesRoute() {
  return <DevicesScreen client={api} onEndCurrent={() => auth.logout()} onConsent={() => void auth.me()} />;
}

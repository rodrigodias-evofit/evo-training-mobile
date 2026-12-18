import { api } from '@/core/api';
import { auth } from '@/core/auth';
import { AccessList, privacyApi } from '@/features/privacy';

const privacy = privacyApi(api);

export default function AccessRoute() {
  return <AccessList api={privacy} onConsent={() => void auth.me()} />;
}

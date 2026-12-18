import { api } from '@/core/api';
import { auth, localStore } from '@/core/auth';
import { NoticeScreen, privacyApi } from '@/features/privacy';

const privacy = privacyApi(api);

export default function NoticeRoute() {
  return <NoticeScreen api={privacy} store={localStore} onConsent={() => void auth.me()} />;
}

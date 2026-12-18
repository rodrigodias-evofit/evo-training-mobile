import { api } from '@/core/api';
import { auth, useSession } from '@/core/auth';
import { useSync } from '@/core/sync/sync-provider';
import { MeScreen, privacyApi } from '@/features/privacy';

const privacy = privacyApi(api);

export default function MeRoute() {
  const session = useSession();
  const sync = useSync();
  if (session.status !== 'signedIn') return null;
  const { name, email } = session.me.user;
  return <MeScreen api={privacy} me={{ name, email }} online={sync?.online ?? true} onSaved={() => void auth.me()} />;
}

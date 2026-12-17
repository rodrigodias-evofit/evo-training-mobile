import { api } from '@/core/api';
import { auth, localStore } from '@/core/auth';
import { useSync } from '@/core/sync/sync-provider';
import { DevicesScreen } from '@/features/settings';
import { createLeaveFlow } from '@/features/training';

export default function DevicesRoute() {
  const sync = useSync();
  // Sair da conta: para o envio, tenta enviar e pergunta se sobrou registro. Sair apaga o banco local e o token.
  const flow = createLeaveFlow({ store: localStore, engine: sync?.engine ?? null, signOut: () => auth.logout(), restart: sync?.restart });
  return (
    <DevicesScreen client={api} onEndCurrent={flow.leave} checkLeave={flow.check} onStay={flow.stay} onConsent={() => void auth.me()} />
  );
}

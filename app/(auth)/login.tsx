import { useRouter } from 'expo-router';
import { auth, useSession } from '@/core/auth';
import { erasureNotice, useErasureNotice } from '@/core/auth/wipe-local';
import { messages } from '@/core/i18n/messages.pt-BR';
import { LoginScreen } from '@/features/auth/login-screen';

// Depois do login, o guarda do `_layout` leva para os termos ou para a aba "Hoje".
export default function LoginRoute() {
  const session = useSession();
  const router = useRouter();
  // HIST-ET-027: depois do pedido de apagamento, o login avisa que o pedido foi recebido.
  const erased = useErasureNotice();
  return (
    <LoginScreen
      login={async (email, password, confirmOther) => {
        const result = await auth.login(email, password, confirmOther);
        if (result.ok) erasureNotice.clear();
        return result;
      }}
      sessionEnded={session.status === 'signedOut' && session.ended}
      notice={erased ? messages.privacy.erase.received : null}
      onForgot={() => router.push('/reset-request')}
      onInvite={() => router.push('/invite')}
    />
  );
}

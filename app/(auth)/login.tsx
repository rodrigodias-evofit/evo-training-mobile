import { useRouter } from 'expo-router';
import { auth, useSession } from '@/core/auth';
import { LoginScreen } from '@/features/auth/login-screen';

// Depois do login, o guarda do `_layout` leva para os termos ou para a aba "Hoje".
export default function LoginRoute() {
  const session = useSession();
  const router = useRouter();
  return (
    <LoginScreen
      login={(email, password) => auth.login(email, password)}
      sessionEnded={session.status === 'signedOut' && session.ended}
      onForgot={() => router.push('/reset-request')}
      onInvite={() => router.push('/invite')}
    />
  );
}

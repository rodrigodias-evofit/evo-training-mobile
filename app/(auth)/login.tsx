import { useRouter } from 'expo-router';
import { api, tokenVault } from '@/core/api';
import { LoginScreen } from '@/features/auth/login-screen';

export default function LoginRoute() {
  const router = useRouter();
  return <LoginScreen client={api} vault={tokenVault} onSignedIn={() => router.replace('/hoje')} />;
}

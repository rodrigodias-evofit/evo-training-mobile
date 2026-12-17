import { useRouter } from 'expo-router';
import { PendingList } from '@/features/training';

export default function PendingRoute() {
  const router = useRouter();
  return <PendingList onOpenConsent={() => router.push('/perfil/autorizacoes/health')} />;
}

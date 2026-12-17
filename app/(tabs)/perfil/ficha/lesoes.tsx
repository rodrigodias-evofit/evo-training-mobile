import { useRouter } from 'expo-router';
import { api } from '@/core/api';
import { useVisit } from '@/core/use-visit';
import { InjuriesScreen } from '@/features/profile';

export default function InjuriesRoute() {
  const router = useRouter();
  const visit = useVisit();
  return <InjuriesScreen client={api} visit={visit} onConsent={() => router.push('/perfil/autorizacoes/health')} />;
}

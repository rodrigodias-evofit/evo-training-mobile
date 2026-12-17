import { useRouter } from 'expo-router';
import { api } from '@/core/api';
import { auth } from '@/core/auth';
import { SheetScreen } from '@/features/profile';

export default function SheetRoute() {
  const router = useRouter();
  return (
    <SheetScreen
      client={api} onConsent={() => void auth.me()}
      onInjuries={() => router.push('/perfil/ficha/lesoes')} onMarks={() => router.push('/perfil/ficha/marcas')}
    />
  );
}

import { useRouter } from 'expo-router';
import { api } from '@/core/api';
import { auth } from '@/core/auth';
import { useVisit } from '@/core/use-visit';
import { ConsentsScreen } from '@/features/consents';

export default function ConsentsRoute() {
  const router = useRouter();
  const visit = useVisit();
  // A chave recomeça a tela na volta: ela nunca mostra o estado de antes da decisão.
  return (
    <ConsentsScreen
      key={visit} client={api} onConsent={() => void auth.me()}
      onOpen={(kind) => router.push({ pathname: '/perfil/autorizacoes/[kind]', params: { kind } })}
    />
  );
}

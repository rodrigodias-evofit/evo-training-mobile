import { Redirect, useLocalSearchParams } from 'expo-router';
import { api } from '@/core/api';
import { auth } from '@/core/auth';
import { ConsentScreen, isConsentKind } from '@/features/consents';

export default function ConsentRoute() {
  const { kind } = useLocalSearchParams<{ kind: string }>();
  if (!isConsentKind(kind)) return <Redirect href="/perfil/autorizacoes" />;
  return <ConsentScreen client={api} kind={kind} onConsent={() => void auth.me()} />;
}

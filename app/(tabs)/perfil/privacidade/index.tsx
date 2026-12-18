import { useRouter } from 'expo-router';
import { PrivacyMenuScreen } from '@/features/privacy';

/** Menu "Privacidade e meus dados" (HIST-ET-027). */
export default function PrivacyRoute() {
  const router = useRouter();
  return <PrivacyMenuScreen onOpen={(href) => router.push(href)} />;
}

import { useRouter } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { auth } from '@/core/auth';
import { theme } from '@/core/theme';
import { InviteScreen } from '@/features/auth/invite-screen';

// Com uma conta já conectada, o guarda do `_layout` não abre esta tela. Depois do aceite, ele leva para a aba "Hoje".
export default function InviteRoute() {
  const router = useRouter();
  return (
    <SafeAreaView style={styles.page}>
      <InviteScreen client={api} accept={(answer) => auth.acceptInvite(answer)} onLogin={() => router.dismissTo('/login')} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: theme.background } });

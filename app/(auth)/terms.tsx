import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { auth } from '@/core/auth';
import { theme } from '@/core/theme';
import { TermsScreen } from '@/features/settings';

export default function TermsRoute() {
  // Esta rota não tem cabeçalho: sem a margem, o título ficaria sob a barra de status.
  return (
    <SafeAreaView style={styles.page}>
      <TermsScreen client={api} onAccepted={() => auth.me()} onLeave={() => auth.logout()} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: theme.background } });

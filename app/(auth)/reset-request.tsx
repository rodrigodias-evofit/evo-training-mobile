import { useRouter } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { theme } from '@/core/theme';
import { ResetRequestScreen } from '@/features/auth/reset-screens';

export default function ResetRequestRoute() {
  const router = useRouter();
  return (
    <SafeAreaView style={styles.page}>
      <ResetRequestScreen client={api} onHaveCode={() => router.push('/reset-confirm')} onLogin={() => router.dismissTo('/login')} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: theme.background } });

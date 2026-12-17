import { useRouter } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { theme } from '@/core/theme';
import { ResetConfirmScreen } from '@/features/auth/reset-screens';

export default function ResetConfirmRoute() {
  const router = useRouter();
  return (
    <SafeAreaView style={styles.page}>
      <ResetConfirmScreen client={api} onAskAgain={() => router.dismissTo('/reset-request')} onLogin={() => router.dismissTo('/login')} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: theme.background } });

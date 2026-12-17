import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { auth, localStore } from '@/core/auth';
import { theme } from '@/core/theme';
import { TermsScreen } from '@/features/settings';
import { LeaveQuestion } from '@/components/leave-question';
import { createLeaveFlow } from '@/features/training';

// Aqui o envio não está ligado: a saída só conta o que sobrou no aparelho e pergunta antes de apagar.
const flow = createLeaveFlow({ store: localStore, engine: null, signOut: () => auth.logout() });

export default function TermsRoute() {
  const [question, setQuestion] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  async function leave() {
    const asked = await flow.check();
    if (asked) setQuestion(asked);
    else await flow.leave();
  }
  // Esta rota não tem cabeçalho: sem a margem, o título ficaria sob a barra de status.
  return (
    <SafeAreaView style={styles.page}>
      {question ? (
        <View style={styles.question}>
          <LeaveQuestion
            question={question}
            busy={leaving}
            onStay={() => setQuestion(null)}
            onLeave={() => {
              setLeaving(true);
              void flow.leave().finally(() => setLeaving(false));
            }}
          />
        </View>
      ) : (
        <TermsScreen client={api} onAccepted={() => auth.me()} onLeave={leave} />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: theme.background }, question: { padding: 16 } });

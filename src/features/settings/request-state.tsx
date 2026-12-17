import { StyleSheet, View } from 'react-native';
import { StateConsentNeeded, StateError, StateForbidden, StateLoading, StateOffline } from '@/components/states';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { ActionButton } from './action-button';
import type { LoadState } from './request';

interface RequestStateProps {
  state: Exclude<LoadState<unknown>, { status: 'ready' }>;
  offlineHelp: string;
  onRetry: () => void;
  /** Leva ao lugar em que a pessoa dá o aceite que falta. */
  onConsent: () => void;
}

/** Carregando, erro, sem internet, sem acesso e autorização recusada ou revogada. O vazio é de cada tela. */
export function RequestState({ state, offlineHelp, onRetry, onConsent }: RequestStateProps) {
  if (state.status === 'loading') return <StateLoading slow={state.slow} onRetry={onRetry} />;
  switch (state.failure) {
    case 'offline':
      return (
        <View style={styles.page}>
          <StateOffline keepsWorking={offlineHelp} />
          <View style={styles.action}>
            <ActionButton label={messages.state.retry} onPress={onRetry} />
          </View>
        </View>
      );
    case 'forbidden':
      return <StateForbidden />;
    case 'consent':
      return <StateConsentNeeded {...messages.consentTerms} onGo={onConsent} />;
    default:
      return <StateError onRetry={onRetry} />;
  }
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.background },
  action: { padding: 24 },
});

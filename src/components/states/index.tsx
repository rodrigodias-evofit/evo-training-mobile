import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, TOUCH_TARGET } from '@/core/theme';

interface StateProps {
  title: string;
  description?: string;
  action?: { label: string; onPress: () => void };
  children?: ReactNode;
}

function Box({ role, title, description, action, children }: StateProps & { role: 'status' | 'alert' }) {
  return (
    <View role={role} accessibilityLiveRegion={role === 'alert' ? 'assertive' : 'polite'} style={styles.box}>
      <Text role="heading" style={styles.title}>{title}</Text>
      {description ? <Text style={styles.description}>{description}</Text> : null}
      {children}
      {action ? (
        <Pressable role="button" accessibilityLabel={action.label} onPress={action.onPress} style={styles.button}>
          <Text style={styles.buttonText}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const retry = (onRetry?: () => void) => (onRetry ? { label: messages.state.retry, onPress: onRetry } : undefined);

export const StateEmpty = (p: StateProps) => <Box role="status" {...p} />;

/** Quem chama passa `slow` depois de 10 segundos de espera. */
export const StateLoading = (p: { slow?: boolean; onRetry?: () => void }) => (
  <Box role="status" title={p.slow ? messages.state.loadingSlow : messages.state.loading} action={p.slow ? retry(p.onRetry) : undefined} />
);

export const StateError = (p: { description?: string; onRetry?: () => void }) => (
  <Box role="alert" title={messages.state.error} description={p.description} action={retry(p.onRetry)} />
);

export const StateOffline = (p: { keepsWorking?: string }) => (
  <Box role="status" title={messages.state.offline} description={p.keepsWorking} />
);

export const StateForbidden = () => (
  <Box role="alert" title={messages.state.forbidden} description={messages.state.forbiddenHelp} />
);

export const StateConsentNeeded = (p: { missing: string; unlocks: string; unchanged: string; onGo: () => void }) => (
  <Box
    role="alert"
    title={messages.state.consentNeeded(p.missing)}
    description={`${p.unlocks} ${p.unchanged}`}
    action={{ label: messages.state.consentGo, onPress: p.onGo }}
  />
);

const styles = StyleSheet.create({
  box: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: theme.background },
  title: { fontSize: 18, fontWeight: '600', color: theme.text, textAlign: 'center' },
  description: { marginTop: 8, fontSize: 14, color: theme.textMuted, textAlign: 'center' },
  button: {
    marginTop: 16, minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, paddingHorizontal: 16, borderRadius: 4,
    alignItems: 'center', justifyContent: 'center', backgroundColor: theme.accent,
  },
  buttonText: { color: theme.accentFg, fontSize: 16, fontWeight: '600' },
});

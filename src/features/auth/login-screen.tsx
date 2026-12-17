import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import type { LoginResult } from '@/core/auth/auth-service';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, TOUCH_TARGET } from '@/core/theme';

interface LoginScreenProps {
  login: (email: string, password: string) => Promise<LoginResult>;
  /** A API encerrou a sessão anterior. */
  sessionEnded?: boolean;
}

function textOf(result: Exclude<LoginResult, { ok: true }>): string {
  if (result.reason === 'failed') return messages.state.error;
  if (result.reason === 'notAthlete') return messages.login.notAthlete;
  const retry = result.retryAfterSec === null ? '' : ` ${messages.login.retryIn(Math.max(1, Math.ceil(result.retryAfterSec / 60)))}`;
  return messages.login[result.reason] + retry;
}

export function LoginScreen({ login, sessionEnded = false }: LoginScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function submit() {
    if (sending) return;
    if (!email.trim() || !password) return setError(messages.login.required);
    setSending(true);
    setError(null);
    const result = await login(email.trim(), password);
    setSending(false);
    if (!result.ok) setError(textOf(result));
  }

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <Text role="heading" style={styles.title}>{messages.login.title}</Text>
      {sessionEnded ? <Text role="status" style={styles.notice}>{messages.login.sessionEnded}</Text> : null}

      <Text style={styles.label}>{messages.login.email}</Text>
      <TextInput
        accessibilityLabel={messages.login.email}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        keyboardType="email-address"
        style={styles.input}
      />

      <Text style={styles.label}>{messages.login.password}</Text>
      <TextInput
        accessibilityLabel={messages.login.password}
        value={password}
        onChangeText={setPassword}
        onSubmitEditing={submit}
        autoCapitalize="none"
        autoComplete="current-password"
        autoCorrect={false}
        secureTextEntry
        style={styles.input}
      />

      {error ? <Text role="alert" accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text> : null}

      <Pressable role="button" accessibilityLabel={messages.login.submit} aria-busy={sending} disabled={sending} onPress={submit} style={styles.button}>
        <Text style={styles.buttonText}>{sending ? messages.login.submitting : messages.login.submit}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center', width: '100%', maxWidth: 480, alignSelf: 'center', padding: 24, backgroundColor: theme.background },
  title: { fontSize: 24, fontWeight: '700', color: theme.text },
  notice: { marginTop: 16, fontSize: 16, color: theme.text },
  label: { marginTop: 16, marginBottom: 4, fontSize: 14, color: theme.text },
  input: {
    minHeight: TOUCH_TARGET, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.border, borderRadius: 4,
    fontSize: 16, color: theme.text,
  },
  error: { marginTop: 16, fontSize: 14, color: theme.danger },
  button: {
    marginTop: 24, minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, borderRadius: 4,
    alignItems: 'center', justifyContent: 'center', backgroundColor: theme.accent,
  },
  buttonText: { fontSize: 16, fontWeight: '600', color: theme.accentFg },
});

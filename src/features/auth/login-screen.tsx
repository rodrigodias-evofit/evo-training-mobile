import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import type { ApiClient } from '@/api/client';
import type { TokenVault } from '@/core/auth/token-vault';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, TOUCH_TARGET } from '@/core/theme';

interface LoginScreenProps {
  client: ApiClient;
  vault: TokenVault;
  onSignedIn: () => void;
}

export function LoginScreen({ client, vault, onSignedIn }: LoginScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  /** Devolve o texto do erro, ou `null` quando o token já está no vault. */
  async function signIn(): Promise<string | null> {
    if (!email.trim() || !password) return messages.login.required;
    try {
      const { data, response } = await client.POST('/v1/auth/login', {
        body: { email: email.trim(), password, client: 'mobile' },
      });
      if (!data) return response.status === 401 ? messages.login.invalid : messages.state.error;
      await vault.set(data.token);
      return null;
    } catch {
      return messages.state.error; // sem rede, ou o aparelho recusou a gravação
    }
  }

  async function submit() {
    if (sending) return;
    setSending(true);
    setError(null);
    const failure = await signIn();
    setSending(false);
    if (failure) setError(failure);
    else onSignedIn();
  }

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <Text role="heading" style={styles.title}>{messages.login.title}</Text>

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

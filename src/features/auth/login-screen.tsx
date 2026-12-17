import { useState } from 'react';
import { Button } from '@/components/button';
import { Field } from '@/components/fields';
import { Alert, FormPage, Notice } from '@/components/page';
import type { LoginResult } from '@/core/auth/auth-service';
import { messages } from '@/core/i18n/messages.pt-BR';

interface LoginScreenProps {
  login: (email: string, password: string) => Promise<LoginResult>;
  /** A API encerrou a sessão anterior. */
  sessionEnded?: boolean;
  onForgot: () => void;
  onInvite: () => void;
}

function textOf(result: Exclude<LoginResult, { ok: true }>): string {
  if (result.reason === 'failed') return messages.state.error;
  if (result.reason === 'notAthlete') return messages.login.notAthlete;
  const retry = result.retryAfterSec === null ? '' : ` ${messages.login.retryIn(Math.max(1, Math.ceil(result.retryAfterSec / 60)))}`;
  return messages.login[result.reason] + retry;
}

export function LoginScreen({ login, sessionEnded = false, onForgot, onInvite }: LoginScreenProps) {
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
    <FormPage title={messages.login.title}>
      {sessionEnded ? <Notice>{messages.login.sessionEnded}</Notice> : null}
      <Field label={messages.login.email} value={email} onChangeText={setEmail} autoComplete="email" keyboardType="email-address" />
      <Field
        label={messages.login.password} value={password} onChangeText={setPassword} onSubmitEditing={submit}
        autoComplete="current-password" secureTextEntry
      />
      <Alert>{error}</Alert>
      <Button label={messages.login.submit} busyLabel={messages.login.submitting} busy={sending} onPress={submit} />
      <Button variant="link" label={messages.login.forgot} onPress={onForgot} />
      <Button variant="link" label={messages.login.haveInvite} onPress={onInvite} />
    </FormPage>
  );
}

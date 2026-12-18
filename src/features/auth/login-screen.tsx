import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Field } from '@/components/fields';
import { Alert, FormPage, Notice } from '@/components/page';
import type { ConfirmOtherAccount, LoginResult } from '@/core/auth/auth-service';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';

interface LoginScreenProps {
  /** `confirmOther`: a tela pergunta se pode apagar os registros de outra conta guardados no aparelho. */
  login: (email: string, password: string, confirmOther: ConfirmOtherAccount) => Promise<LoginResult>;
  /** A API encerrou a sessão anterior. */
  sessionEnded?: boolean;
  /** Aviso no alto da tela, como "Pedido de apagamento recebido." (HIST-ET-027). Vale mais que o de sessão encerrada. */
  notice?: string | null;
  onForgot: () => void;
  onInvite: () => void;
}

function textOf(result: Exclude<LoginResult, { ok: true }>): string {
  if (result.reason === 'failed') return messages.state.error;
  if (result.reason === 'notAthlete') return messages.login.notAthlete;
  if (result.reason === 'cancelled') return messages.login.cancelled;
  const retry = result.retryAfterSec === null ? '' : ` ${messages.login.retryIn(Math.max(1, Math.ceil(result.retryAfterSec / 60)))}`;
  return messages.login[result.reason] + retry;
}

export function LoginScreen({ login, sessionEnded = false, notice = null, onForgot, onInvite }: LoginScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [asking, setAsking] = useState(false);
  const answer = useRef<((yes: boolean) => void) | null>(null);

  /** Mostra a pergunta e espera o toque. Só "Apagar e entrar" devolve verdadeiro. */
  const confirmOther: ConfirmOtherAccount = () => new Promise<boolean>((resolve) => {
    answer.current = resolve;
    setAsking(true);
  });
  function reply(yes: boolean) {
    setAsking(false);
    answer.current?.(yes);
    answer.current = null;
  }

  async function submit() {
    if (sending) return;
    if (!email.trim() || !password) return setError(messages.login.required);
    setSending(true);
    setError(null);
    const result = await login(email.trim(), password, confirmOther);
    setSending(false);
    if (!result.ok) setError(textOf(result));
  }

  return (
    <FormPage title={messages.login.title}>
      {notice ? <Notice>{notice}</Notice> : sessionEnded ? <Notice>{messages.login.sessionEnded}</Notice> : null}
      <Field label={messages.login.email} value={email} onChangeText={setEmail} autoComplete="email" keyboardType="email-address" />
      <Field
        label={messages.login.password} value={password} onChangeText={setPassword} onSubmitEditing={submit}
        autoComplete="current-password" secureTextEntry
      />
      <Alert>{error}</Alert>
      {asking ? (
        <View role="alertdialog" aria-label={messages.login.otherAccount} style={styles.question}>
          <Text style={styles.text}>{messages.login.otherAccount}</Text>
          <Button label={messages.login.otherAccountNo} onPress={() => reply(false)} />
          <Button variant="secondary" label={messages.login.otherAccountYes} onPress={() => reply(true)} />
        </View>
      ) : null}
      <Button label={messages.login.submit} busyLabel={messages.login.submitting} busy={sending} onPress={submit} />
      <Button variant="link" label={messages.login.forgot} onPress={onForgot} />
      <Button variant="link" label={messages.login.haveInvite} onPress={onInvite} />
    </FormPage>
  );
}

const styles = StyleSheet.create({
  question: { gap: 8, padding: 12, borderWidth: 2, borderColor: theme.danger, borderRadius: theme.radius.md },
  text: { fontFamily: theme.font.body, fontSize: 15, lineHeight: 22, color: theme.text },
});

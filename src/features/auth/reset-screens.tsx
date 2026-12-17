import { useState } from 'react';
import type { ApiClient } from '@/api/client';
import { Button } from '@/components/button';
import { Field, PrivateField } from '@/components/fields';
import { Alert, FormPage, Notice, Paragraph, SlowNotice } from '@/components/page';
import { call, refusalText, useSending } from '@/components/request';
import { StateEmpty } from '@/components/states';
import { messages } from '@/core/i18n/messages.pt-BR';
import { parseReset } from './parse-invite';
import { passwordFits } from './password';

interface RequestProps {
  client: ApiClient;
  onHaveCode: () => void;
  onLogin: () => void;
}

/** Depois do envio, a mensagem é sempre a mesma: a tela não diz se o e-mail está cadastrado. */
export function ResetRequestScreen({ client, onHaveCode, onLogin }: RequestProps) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const { sending, slow, run } = useSending();

  async function submit() {
    setSent(false);
    if (!email.trim()) return setError(messages.reset.emailRequired);
    setError(null);
    const answer = await call(client.POST('/v1/auth/password-reset/request', { body: { email: email.trim() } }), 202);
    if (answer.ok) setSent(true);
    else setError(refusalText(answer.refusal, messages.reset.offline));
  }

  return (
    <FormPage title={messages.reset.title}>
      <Paragraph>{messages.reset.intro}</Paragraph>
      <Field
        label={messages.login.email} value={email} onChangeText={setEmail} onSubmitEditing={() => void run(submit)}
        autoComplete="email" keyboardType="email-address" maxLength={254} error={error}
      />
      {sent ? <Notice>{`${messages.reset.sent} ${messages.reset.sentHelp}`}</Notice> : null}
      <SlowNotice slow={slow} />
      <Button label={messages.reset.submit} busyLabel={messages.reset.submitting} busy={sending} onPress={() => void run(submit)} />
      <Button variant="link" label={messages.reset.haveCode} onPress={onHaveCode} />
      <Button variant="link" label={messages.account.backToLogin} onPress={onLogin} />
    </FormPage>
  );
}

interface ConfirmProps {
  client: ApiClient;
  onAskAgain: () => void;
  onLogin: () => void;
}

/** O código fica só no estado desta tela: não vai para o endereço, para o aparelho nem para o log. */
export function ResetConfirmScreen({ client, onAskAgain, onLogin }: ConfirmProps) {
  const [text, setText] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ code?: string; password?: string; form?: string }>({});
  const [done, setDone] = useState(false);
  const { sending, slow, run } = useSending();

  async function submit() {
    const token = parseReset(text);
    const fits = passwordFits(password);
    setErrors({ code: token ? undefined : messages.reset.codeInvalid, password: fits ? undefined : messages.account.passwordWeak });
    if (!token || !fits) return;
    const answer = await call(client.POST('/v1/auth/password-reset/confirm', { body: { token, newPassword: password } }), 204);
    if (answer.ok) {
      setText('');
      setPassword('');
      return setDone(true);
    }
    const { refusal } = answer;
    if (refusal.code === 'TOKEN_INVALID') return setErrors({ code: messages.reset.expired });
    if (refusal.code === 'PASSWORD_WEAK') return setErrors({ password: messages.account.passwordWeak });
    setErrors({ form: refusalText(refusal, messages.reset.offline) });
  }

  if (done) {
    return <StateEmpty title={messages.reset.doneTitle} description={messages.reset.doneHelp} action={{ label: messages.account.goToLogin, onPress: onLogin }} />;
  }
  return (
    <FormPage title={messages.reset.confirmTitle}>
      <Paragraph>{messages.reset.confirmIntro}</Paragraph>
      <PrivateField label={messages.reset.code} value={text} onChangeText={setText} error={errors.code} />
      <Field
        label={messages.account.newPassword} help={messages.account.passwordHelp} value={password} onChangeText={setPassword}
        autoComplete="new-password" secureTextEntry error={errors.password}
      />
      <Alert>{errors.form ?? null}</Alert>
      <SlowNotice slow={slow} />
      <Button label={messages.reset.confirmSubmit} busyLabel={messages.reset.confirmSubmitting} busy={sending} onPress={() => void run(submit)} />
      <Button variant="link" label={messages.reset.askAgain} busy={sending} onPress={onAskAgain} />
      <Button variant="link" label={messages.account.backToLogin} busy={sending} onPress={onLogin} />
    </FormPage>
  );
}

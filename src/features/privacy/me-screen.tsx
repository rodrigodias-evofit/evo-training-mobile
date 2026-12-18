import { useState } from 'react';
import { Button } from '@/components/button';
import { Field } from '@/components/fields';
import { Alert, Notice, Page, Paragraph } from '@/components/page';
import { refusalText, useSending, type Refusal } from '@/components/request';
import { maskDate, parseDate, todayInBrasilia } from '@/core/i18n/input';
import { messages } from '@/core/i18n/messages.pt-BR';
import type { MeChange, PrivacyApi } from './privacy-api';

const t = messages.privacy;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface MeForm {
  name: string;
  email: string;
  /** DD/MM/AAAA; vazio mantém a data atual. */
  birthDate: string;
  password: string;
}

/**
 * O corpo da rota 8, só com o que mudou. Mudar o nome não pede senha; e-mail e data de nascimento pedem.
 * Devolve o erro de cada campo, ou `nothing` quando nada mudou.
 */
export function meChange(form: MeForm, current: { name: string; email: string }, now = new Date()):
  | { ok: true; change: MeChange }
  | { ok: false; field: 'name' | 'email' | 'birthDate' | 'password' | 'nothing'; text: string } {
  const name = form.name.trim();
  const email = form.email.trim();
  if (!name) return { ok: false, field: 'name', text: t.me.nameRequired };
  if (!EMAIL.test(email)) return { ok: false, field: 'email', text: t.me.emailInvalid };
  const change: MeChange = {};
  if (name !== current.name) change.name = name;
  if (email.toLowerCase() !== current.email.toLowerCase()) change.email = email;
  if (form.birthDate.trim()) {
    const iso = parseDate(form.birthDate.trim());
    if (!iso) return { ok: false, field: 'birthDate', text: messages.dates.invalid };
    if (iso > todayInBrasilia(now)) return { ok: false, field: 'birthDate', text: messages.dates.future };
    change.birthDate = iso;
  }
  if (Object.keys(change).length === 0) return { ok: false, field: 'nothing', text: t.me.nothing };
  const needsPassword = change.email !== undefined || change.birthDate !== undefined;
  if (needsPassword && !form.password) return { ok: false, field: 'password', text: t.me.passwordNeeded };
  return { ok: true, change: needsPassword ? { ...change, currentPassword: form.password } : change };
}

/** Rota 8 recusada. */
export function meFailureText(refusal: Refusal): string {
  if (refusal.code === 'PASSWORD_INVALID') return t.passwordWrong;
  if (refusal.code === 'AGE_UNDER_18') return t.me.under18;
  if (refusal.code === 'EMAIL_IN_USE') return t.me.emailInUse;
  if (refusal.status === 429) return t.tooMany;
  return refusalText(refusal, t.me.offline);
}

interface MeScreenProps {
  api: Pick<PrivacyApi, 'updateMe'>;
  me: { name: string; email: string };
  online: boolean;
  /** A API gravou: o aplicativo lê o usuário de novo. */
  onSaved: () => void;
}

/** "Meus dados pessoais": nome, e-mail e data de nascimento (rota 8). A senha sai da tela a cada tentativa. */
export function MeScreen({ api, me, online, onSaved }: MeScreenProps) {
  const [form, setForm] = useState<MeForm>({ name: me.name, email: me.email, birthDate: '', password: '' });
  const [error, setError] = useState<{ field: string; text: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const { sending, run } = useSending();
  const set = (key: keyof MeForm) => (value: string) => setForm((old) => ({ ...old, [key]: key === 'birthDate' ? maskDate(value) : value }));
  const fieldError = (field: string) => (error?.field === field ? error.text : null);

  const save = () => run(async () => {
    setDone(null);
    const built = meChange(form, me);
    setForm((old) => ({ ...old, password: '' }));
    if (!built.ok) return setError({ field: built.field, text: built.text });
    setError(null);
    const answer = await api.updateMe(built.change);
    if (!answer.ok) return setError({ field: 'form', text: meFailureText(answer.refusal) });
    setForm((old) => ({ ...old, birthDate: '' }));
    setDone(built.change.email ? t.me.savedEmail : t.me.saved);
    onSaved();
  });

  return (
    <Page>
      <Paragraph>{t.me.intro}</Paragraph>
      <Field label={t.me.name} value={form.name} onChangeText={set('name')} autoCapitalize="words" autoComplete="name" error={fieldError('name')} />
      <Field label={t.me.email} value={form.email} onChangeText={set('email')} autoComplete="email" keyboardType="email-address" error={fieldError('email')} />
      <Field
        label={t.me.birthDate} help={t.me.birthDateHelp} value={form.birthDate} onChangeText={set('birthDate')} keyboardType="number-pad"
        error={fieldError('birthDate')}
      />
      <Field
        label={t.password} help={t.me.passwordHelp} value={form.password} onChangeText={set('password')} secureTextEntry autoComplete="off"
        importantForAutofill="no" error={fieldError('password')}
      />
      {online ? null : <Notice>{t.offlineReason(t.me.offline)}</Notice>}
      <Alert>{fieldError('nothing') ?? fieldError('form')}</Alert>
      {done ? <Notice>{done}</Notice> : null}
      <Button label={t.me.save} busyLabel={t.me.saving} busy={sending} disabled={!online} onPress={() => void save()} />
    </Page>
  );
}

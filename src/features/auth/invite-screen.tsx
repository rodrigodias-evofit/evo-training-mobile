import { useRef, useState } from 'react';
import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { Button } from '@/components/button';
import { EquipmentPicker } from '@/components/equipment-picker';
import { Checkbox, Field, PrivateField } from '@/components/fields';
import { Alert, FormPage, Paragraph, Section, SlowNotice, StatePage } from '@/components/page';
import { call, limitedText, refusalOf, refusalText, SLOW_AFTER_MS, useSending, type LoadState } from '@/components/request';
import { RequestState } from '@/components/request-state';
import { StateEmpty } from '@/components/states';
import type { AcceptResult, InviteAnswer } from '@/core/auth/auth-service';
import { maskDate } from '@/core/i18n/input';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { isAdult, parseBirthDate } from './birth-date';
import { parseInvite } from './parse-invite';
import { passwordFits } from './password';

type Invite = components['schemas']['InviteInspectResponse'];
type Document = components['schemas']['InviteDocument'];

type Step =
  | { at: 'code' }
  | { at: 'waiting'; state: Exclude<LoadState<never>, { status: 'ready' }> }
  | { at: 'web' } // convite de treinador ou de administrador (L-83)
  | { at: 'form'; invite: Invite }
  | { at: 'created' };

interface InviteScreenProps {
  client: ApiClient;
  accept: (answer: InviteAnswer) => Promise<AcceptResult>;
  onLogin: () => void;
}

const isInvite = (data: Invite | undefined) => !!data?.roles && Array.isArray(data.documents);
const versions = (documents: Document[]) => documents.map(({ docKind, version }) => `${docKind}-${version}`).join();

/** O código do convite fica só no estado desta tela: não vai para o endereço, para o aparelho nem para o log. */
export function InviteScreen({ client, accept, onLogin }: InviteScreenProps) {
  const [text, setText] = useState('');
  const [token, setToken] = useState('');
  const [step, setStep] = useState<Step>({ at: 'code' });
  const [codeError, setCodeError] = useState<string | null>(null);
  const request = useRef(0); // uma resposta antiga nunca troca a nova

  const inspect = (code: string) => call(client.POST('/v1/auth/invites/inspect', { body: { token: code } }), 200);

  async function open(code: string) {
    request.current += 1;
    const id = request.current;
    const apply = (next: Step) => {
      if (id === request.current) setStep(next);
    };
    apply({ at: 'waiting', state: { status: 'loading', slow: false } });
    const timer = setTimeout(() => apply({ at: 'waiting', state: { status: 'loading', slow: true } }), SLOW_AFTER_MS);
    const answer = await inspect(code);
    clearTimeout(timer);
    if (id !== request.current) return;

    if (answer.ok) {
      if (!isInvite(answer.data)) return apply({ at: 'waiting', state: { status: 'failed', refusal: refusalOf(200, null, null) } });
      setText('');
      if (answer.data.roles.athlete) return apply({ at: 'form', invite: answer.data });
      setToken('');
      return apply({ at: 'web' });
    }
    const { refusal } = answer;
    const limited = refusal.failure === 'limited';
    if (limited || refusal.status === 410 || refusal.status === 400) {
      setCodeError(limited ? limitedText(refusal.retryAfterSec) : refusal.status === 410 ? messages.invite.expired : messages.invite.codeInvalid);
      return apply({ at: 'code' });
    }
    apply({ at: 'waiting', state: { status: 'failed', refusal } });
  }

  function submitCode() {
    const code = parseInvite(text);
    setCodeError(code ? null : messages.invite.codeInvalid);
    if (!code) return;
    setToken(code);
    void open(code);
  }

  /** Lê os documentos de novo. Devolve `true` quando o texto mudou: o aceite vale só para o que a pessoa leu. */
  async function refreshDocuments(shown: Document[]): Promise<boolean> {
    const answer = await inspect(token);
    if (!answer.ok || !isInvite(answer.data) || versions(answer.data.documents) === versions(shown)) return false;
    setStep({ at: 'form', invite: answer.data });
    return true;
  }

  const login = <Button variant="link" label={messages.account.backToLogin} onPress={onLogin} />;
  const retry = () => void open(token);

  switch (step.at) {
    case 'waiting':
      return (
        <StatePage footer={login}>
          <RequestState state={step.state} offlineHelp={messages.invite.offline} onRetry={retry} onConsent={retry} />
        </StatePage>
      );
    case 'web':
      return <StatePage footer={login}><StateEmpty title={messages.invite.webTitle} description={messages.invite.webHelp} /></StatePage>;
    case 'created':
      return (
        <StateEmpty title={messages.invite.createdTitle} description={messages.invite.createdHelp} action={{ label: messages.account.goToLogin, onPress: onLogin }} />
      );
    case 'form':
      if (step.invite.documents.length === 0) {
        return (
          <StatePage footer={login}>
            <StateEmpty title={messages.invite.noDocuments} description={messages.invite.noDocumentsHelp} action={{ label: messages.state.retry, onPress: retry }} />
          </StatePage>
        );
      }
      return (
        <AnswerForm
          invite={step.invite}
          accept={(answer) => accept({ ...answer, token })}
          refreshDocuments={refreshDocuments}
          onCreated={() => {
            setToken('');
            setStep({ at: 'created' });
          }}
          onLogin={onLogin}
        />
      );
    default:
      return (
        <FormPage title={messages.invite.title}>
          <Paragraph>{messages.invite.intro}</Paragraph>
          <PrivateField label={messages.invite.code} value={text} onChangeText={setText} onSubmitEditing={submitCode} error={codeError} />
          <Button label={messages.invite.submitCode} onPress={submitCode} />
          {login}
        </FormPage>
      );
  }
}

interface AnswerFormProps {
  invite: Invite;
  accept: (answer: Omit<InviteAnswer, 'token'>) => Promise<AcceptResult>;
  refreshDocuments: (shown: Document[]) => Promise<boolean>;
  onCreated: () => void;
  onLogin: () => void;
}

type Errors = Partial<Record<'name' | 'password' | 'birthDate' | 'equipment' | 'documents' | 'form', string>>;

function AnswerForm({ invite, accept, refreshDocuments, onCreated, onLogin }: AnswerFormProps) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [equipment, setEquipment] = useState<string[] | null>(null);
  const [birthText, setBirthText] = useState('');
  const [checked, setChecked] = useState<Document['docKind'][]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const { sending, slow, run } = useSending();
  const { documents } = invite;

  async function submit() {
    const birthDate = parseBirthDate(birthText);
    const found: Errors = {};
    if (!name.trim()) found.name = messages.invite.nameRequired;
    if (!passwordFits(password)) found.password = messages.account.passwordWeak;
    if (!birthDate) found.birthDate = messages.invite.birthDateInvalid;
    else if (!isAdult(birthDate)) found.birthDate = messages.invite.under18;
    if (invite.equipmentOptions?.length && equipment === null) found.equipment = messages.equipment.required;
    if (!documents.every(({ docKind }) => checked.includes(docKind))) found.documents = messages.invite.docsRequired;
    setErrors(found);
    if (!birthDate || Object.keys(found).length > 0) return;

    const result = await accept({
      ...(equipment !== null ? { equipment } : {}),
      name: name.trim(), password, birthDate, acceptedDocs: documents.map(({ docKind, version }) => ({ docKind, version })),
    });
    if (result.ok) return; // o guarda do `_layout` leva para a aba "Hoje"
    if (result.reason === 'created') return onCreated();
    if (result.reason === 'refused' && result.status === 422 && result.code === 'VALIDATION_FAILED' && (await refreshDocuments(documents))) {
      setChecked([]);
      return setErrors({ documents: messages.terms.outdated });
    }
    setErrors(errorsOf(result));
  }

  return (
    <FormPage title={messages.invite.title}>
      <Paragraph>{messages.invite.team(invite.teamName)}</Paragraph>
      <Paragraph>{messages.invite.email(invite.emailMasked)}</Paragraph>

      <Field label={messages.invite.name} value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" maxLength={120} error={errors.name} />
      <Field
        label={messages.account.password} help={messages.account.passwordHelp} value={password} onChangeText={setPassword}
        autoComplete="new-password" secureTextEntry error={errors.password}
      />
      <Field
        label={messages.invite.birthDate} value={birthText} onChangeText={(value) => setBirthText(maskDate(value))}
        placeholder={messages.invite.birthDateFormat} placeholderTextColor={theme.textMuted} help={messages.invite.birthDateFormat}
        keyboardType="number-pad" autoComplete="birthdate-full" error={errors.birthDate}
      />

      {invite.equipmentOptions?.length ? (
        <EquipmentPicker options={invite.equipmentOptions} selected={equipment} onChange={setEquipment} busy={sending} />
      ) : null}
      {documents.map(({ docKind, version, bodyPt }) => {
        const title = messages.terms.docTitle[docKind];
        const on = checked.includes(docKind);
        return (
          <Section key={`${docKind}-${version}`} title={title}>
            <Paragraph>{bodyPt}</Paragraph>
            <Checkbox
              label={`${messages.terms.accept}: ${title}`} text={messages.terms.accept} checked={on}
              onToggle={() => setChecked(on ? checked.filter((kind) => kind !== docKind) : [...checked, docKind])}
            />
          </Section>
        );
      })}
      <Alert>{equipment === null ? errors.equipment : null}</Alert>
      <Alert>{errors.documents ?? null}</Alert>
      <Alert>{errors.form ?? null}</Alert>
      <SlowNotice slow={slow} />
      <Button label={messages.invite.submit} busyLabel={messages.invite.submitting} busy={sending} onPress={() => void run(submit)} />
      <Button variant="link" label={messages.account.backToLogin} busy={sending} onPress={onLogin} />
    </FormPage>
  );
}

function errorsOf(result: Exclude<AcceptResult, { ok: true } | { reason: 'created' }>): Errors {
  if (result.reason === 'otherAccount') return { form: messages.invite.otherAccount };
  if (result.reason !== 'refused') return { form: result.reason === 'offline' ? `${messages.state.offline} ${messages.invite.offline}` : messages.state.error };
  switch (result.code) {
    case 'AGE_UNDER_18':
      return { birthDate: messages.invite.under18 };
    case 'PASSWORD_WEAK':
      return { password: messages.account.passwordWeak };
    case 'EMAIL_IN_USE':
      return { form: messages.invite.emailInUse };
    case 'TOKEN_INVALID':
      return { form: messages.invite.expiredOnSubmit };
    default:
      return { form: refusalText(refusalOf(result.status, result.code, result.retryAfterSec), messages.invite.offline) };
  }
}

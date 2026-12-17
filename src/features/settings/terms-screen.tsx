import { useCallback, useState } from 'react';
import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { Button } from '@/components/button';
import { Checkbox } from '@/components/fields';
import { Alert, Page, Paragraph, Section, StatePage } from '@/components/page';
import { call, useLoad, useSending } from '@/components/request';
import { RequestState } from '@/components/request-state';
import { StateEmpty } from '@/components/states';
import { messages } from '@/core/i18n/messages.pt-BR';

type TermsDocument = components['schemas']['TermsDocument'];

interface TermsScreenProps {
  client: ApiClient;
  /** Lê o usuário de novo. Devolve `false` quando a API não respondeu. */
  onAccepted: () => Promise<boolean>;
  onLeave: () => Promise<void>;
}

export function TermsScreen({ client, onAccepted, onLeave }: TermsScreenProps) {
  const load = useCallback(() => call(client.GET('/v1/me/terms'), 200), [client]);
  const { state, reload } = useLoad(load);
  const [checked, setChecked] = useState<TermsDocument['docKind'][]>([]);
  const [error, setError] = useState<string | null>(null);
  const { sending, run: send } = useSending();

  /** Devolve o texto do erro, ou `null` quando a API gravou todos os aceites. */
  async function accept(documents: TermsDocument[]): Promise<string | null> {
    for (const { docKind, version } of documents) {
      const answer = await call(client.POST('/v1/me/terms-acceptances', { body: { docKind, version } }), 204);
      if (answer.ok) continue;
      if (answer.refusal.status === 422) {
        // A equipe publicou outra versão. O aceite vale só para o texto que a pessoa leu.
        setChecked([]);
        void reload();
        return messages.terms.outdated;
      }
      return answer.refusal.failure === 'offline' ? messages.state.offline : messages.state.error;
    }
    return (await onAccepted()) ? null : messages.state.error;
  }

  const run = (action: () => Promise<string | null>) => send(async () => {
    setError(null);
    setError(await action().catch(() => messages.state.error));
  });

  const leave = () => run(async () => {
    await onLeave();
    return null;
  });
  const alert = <Alert>{error}</Alert>;
  const leaveButton = <Button variant="secondary" label={messages.terms.leave} busy={sending} onPress={leave} />;

  if (state.status !== 'ready') {
    return (
      <StatePage footer={<>{alert}{leaveButton}</>}>
        <RequestState state={state} offlineHelp={messages.terms.offline} onRetry={reload} onConsent={reload} />
      </StatePage>
    );
  }

  const pending = state.data.documents.filter((document) => !document.accepted);
  if (pending.length === 0) {
    return (
      <StatePage footer={<>{alert}{leaveButton}</>}>
        <StateEmpty title={messages.terms.empty} action={{ label: messages.terms.submit, onPress: () => void run(() => accept([])) }} />
      </StatePage>
    );
  }

  const allChecked = pending.every(({ docKind }) => checked.includes(docKind));
  return (
    <Page title={messages.terms.title}>
      <Paragraph>{messages.terms.intro}</Paragraph>
      {pending.map(({ docKind, version, bodyPt }) => {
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
      {alert}
      <Button
        label={messages.terms.submit} busyLabel={messages.terms.submitting} disabled={!allChecked} busy={sending}
        onPress={() => void run(() => accept(pending))}
      />
      {leaveButton}
    </Page>
  );
}

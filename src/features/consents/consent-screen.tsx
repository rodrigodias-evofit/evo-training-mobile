import { useCallback, useState } from 'react';
import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { Button } from '@/components/button';
import { Choice } from '@/components/fields';
import { Alert, Notice, Page, Paragraph, SlowNotice } from '@/components/page';
import { call, refusalText, useLoad, useSending } from '@/components/request';
import { RequestState } from '@/components/request-state';
import { StateEmpty } from '@/components/states';
import { formatDate, formatTime } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { stateText } from './consents-screen';
import type { ConsentKind } from './required';

type Decision = components['schemas']['DecideConsentRequest']['decision'];

/** Só estes tipos têm dado guardado para apagar. Nos outros, a API recusa `eraseData`. */
const ERASABLE: readonly ConsentKind[] = ['health', 'health_diary', 'album'];
const KEEP_OR_ERASE = [{ value: 'keep', label: messages.consents.keep }, { value: 'erase', label: messages.consents.erase }] as const;

interface ConsentScreenProps {
  client: ApiClient;
  kind: ConsentKind;
  /** Lê o usuário de novo. Com termo pendente, o aplicativo leva à tela de termos. */
  onConsent: () => void;
}

/** Texto vigente, estado e decisão de uma autorização. O estado na tela é sempre o que a API respondeu. */
export function ConsentScreen({ client, kind, onConsent }: ConsentScreenProps) {
  const load = useCallback(async () => {
    const [texts, consents] = await Promise.all([call(client.GET('/v1/consents/texts'), 200), call(client.GET('/v1/athletes/me/consents'), 200)]);
    if (!texts.ok) return texts;
    if (!consents.ok) return consents;
    const data = {
      text: texts.data.texts.find((text) => text.kind === kind),
      status: consents.data.consents.find((consent) => consent.kind === kind),
    };
    return { ok: true as const, data };
  }, [client, kind]);
  const { state, reload, setData } = useLoad(load);
  const { sending, slow, run } = useSending();
  const [stored, setStored] = useState<'keep' | 'erase'>('keep');
  const [error, setError] = useState<string | null>(null);
  /** Por que a tela foi lida de novo: o texto ou o estado mudou na API. */
  const [changed, setChanged] = useState<string | null>(null);

  if (state.status !== 'ready') {
    return <RequestState state={state} offlineHelp={messages.consents.offline} onRetry={reload} onConsent={onConsent} />;
  }
  const { text, status } = state.data;
  if (!text || !status) {
    return <StateEmpty title={messages.consents.empty} action={{ label: messages.state.retry, onPress: () => void reload() }} />;
  }
  const { name, revoking } = messages.consents.kind[kind];
  const granted = status.state === 'granted';
  const erasable = ERASABLE.includes(kind);

  const decide = (decision: Decision) => run(async () => {
    setError(null);
    setChanged(null);
    const eraseData = decision === 'revoked' && erasable ? { eraseData: stored === 'erase' } : {};
    const answer = await call(client.POST('/v1/athletes/me/consents', { body: { kind, textVersion: text.version, decision, ...eraseData } }), 200);
    if (answer.ok) {
      setStored('keep');
      return setData({ text, status: answer.data });
    }
    switch (answer.refusal.code) {
      case 'CONSENT_TEXT_STALE':
        setChanged(messages.consents.outdated);
        return void reload();
      case 'CONSENT_TRANSITION_INVALID':
        setChanged(messages.consents.changed);
        return void reload();
      case 'FEATURE_DISABLED':
        return setError(messages.consents.disabled);
      default:
        setError(refusalText(answer.refusal, messages.consents.notConfirmed));
    }
  });

  const button = (decision: Decision, label: string, variant: 'primary' | 'secondary') => (
    <Button label={label} busyLabel={messages.consents.sending} variant={variant} busy={sending} onPress={() => void decide(decision)} />
  );
  return (
    <Page title={name}>
      <Alert>{changed}</Alert>
      <Notice>{messages.consents.stateNow(stateText(status))}</Notice>
      {status.decidedAt ? <Paragraph>{messages.consents.decidedAt(formatDate(status.decidedAt), formatTime(status.decidedAt))}</Paragraph> : null}
      {status.stale ? <Paragraph>{messages.consents.staleHelp}</Paragraph> : null}
      <Paragraph>{text.bodyPt}</Paragraph>
      {granted ? <Paragraph>{revoking}</Paragraph> : null}
      {granted && erasable ? <Choice label={messages.consents.keepOrErase} options={KEEP_OR_ERASE} value={stored} onChange={setStored} /> : null}
      {granted && stored === 'erase' ? <Notice>{messages.consents.eraseHelp}</Notice> : null}
      <Alert>{error}</Alert>
      <SlowNotice slow={slow} />
      {!granted || status.stale ? button('granted', messages.consents.grant, 'primary') : null}
      {status.state === 'never' || status.state === 'declined' ? button('declined', messages.consents.decline, 'secondary') : null}
      {granted ? button('revoked', messages.consents.revoke, 'secondary') : null}
    </Page>
  );
}

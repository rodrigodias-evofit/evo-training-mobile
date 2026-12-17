import { useCallback } from 'react';
import { View } from 'react-native';
import type { ApiClient } from '@/api/client';
import { LinkRow, Page, Paragraph } from '@/components/page';
import { call, useLoad } from '@/components/request';
import { RequestState } from '@/components/request-state';
import { StateEmpty } from '@/components/states';
import { messages } from '@/core/i18n/messages.pt-BR';
import { CONSENT_KINDS, type ConsentKind, type ConsentStatus } from './required';

export const stateText = ({ state, stale }: ConsentStatus) => messages.consents.state[stale ? 'stale' : state];

interface ConsentsScreenProps {
  client: ApiClient;
  onOpen: (kind: ConsentKind) => void;
  /** Lê o usuário de novo. Com termo pendente, o aplicativo leva à tela de termos. */
  onConsent: () => void;
}

export function ConsentsScreen({ client, onOpen, onConsent }: ConsentsScreenProps) {
  const load = useCallback(() => call(client.GET('/v1/athletes/me/consents'), 200), [client]);
  const { state, reload } = useLoad(load);

  if (state.status !== 'ready') {
    return <RequestState state={state} offlineHelp={messages.consents.offline} onRetry={reload} onConsent={onConsent} />;
  }
  const { consents } = state.data;
  if (consents.length === 0) {
    return <StateEmpty title={messages.consents.empty} action={{ label: messages.state.retry, onPress: () => void reload() }} />;
  }
  return (
    <Page>
      <Paragraph>{messages.consents.intro}</Paragraph>
      <View role="list">
        {CONSENT_KINDS.map((kind) => {
          const status = consents.find((consent) => consent.kind === kind);
          if (!status) return null;
          const { name, allows } = messages.consents.kind[kind];
          return (
            <View role="listitem" key={kind}>
              <LinkRow label={name} badge={stateText(status)} detail={allows} onPress={() => onOpen(kind)} />
            </View>
          );
        })}
      </View>
    </Page>
  );
}

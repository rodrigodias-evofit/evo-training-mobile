import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/button';
import { Page, Paragraph } from '@/components/page';
import { messages } from '@/core/i18n/messages.pt-BR';
import type { OfflinePack } from '@/core/sync/types';

const t = messages.measurements;
type DiaryState = OfflinePack['consents']['health_diary'];

/**
 * Pedido da autorização (f) `health_diary` para as medidas. Sem ela, a tela não mostra medida e não grava nada.
 * `revoked` e `stale` (texto novo) dizem "Autorização desativada"; `none` e `declined` pedem a autorização.
 */
export function MeasurementConsentGate({ state, onActivate, onLater }: { state: DiaryState | null; onActivate: () => void; onLater?: () => void }) {
  const off = state === 'revoked' || state === 'stale';
  return (
    <Page title={off ? t.consentOff : t.consentTitle}>
      <View role="alert" style={styles.box}>
        <Paragraph>{off ? t.consentOffHelp : t.consentIntro}</Paragraph>
        <Paragraph>{messages.consents.kind.health_diary.allows}</Paragraph>
        {state === 'stale' ? <Paragraph>{messages.consents.staleHelp}</Paragraph> : null}
      </View>
      <Button label={t.consentGo} onPress={onActivate} />
      {onLater ? <Button variant="secondary" label={t.consentLater} onPress={onLater} /> : null}
    </Page>
  );
}

const styles = StyleSheet.create({ box: { gap: 8 } });

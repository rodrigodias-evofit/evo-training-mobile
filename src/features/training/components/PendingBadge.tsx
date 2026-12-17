import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/button';
import { LinkRow, Notice } from '@/components/page';
import { messages } from '@/core/i18n/messages.pt-BR';
import { isStale } from '@/core/sync/outbox';
import { theme } from '@/core/theme';
import { useTraining } from '../hooks';

const t = messages.training;

/** Contador do topo: o que falta enviar, "Tentar agora" e o que precisa de atenção. */
export function PendingBadge({ onOpenPending, now = Date.now }: { onOpenPending: () => void; now?: () => number }) {
  const training = useTraining();
  if (!training) return null;
  const { summary, engineState, flushNow } = training.sync;
  const dead = summary.dead.length;
  if (summary.pending === 0 && dead === 0 && engineState.kind !== 'needs-relogin') return null;
  return (
    <View style={styles.box}>
      {summary.pending > 0 ? (
        <View style={styles.line}>
          <View testID="pending-count" style={styles.count}><Notice>{t.pending(summary.pending)}</Notice></View>
          <Button variant="secondary" label={t.tryNow} busy={engineState.kind === 'sending'} onPress={() => void flushNow()} />
        </View>
      ) : null}
      {isStale(summary, now()) ? <Notice>{t.stale}</Notice> : null}
      {engineState.kind === 'needs-relogin' ? <Notice>{t.needsRelogin}</Notice> : null}
      {dead > 0 ? <LinkRow label={t.attention(dead)} onPress={onOpenPending} /> : null}
      {dead === 0 && summary.pending > 0 ? <LinkRow label={t.pendingTitle} onPress={onOpenPending} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8, padding: 12, borderWidth: 1, borderColor: theme.border, borderRadius: 4 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  count: { flexShrink: 1 },
});

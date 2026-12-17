import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Notice, Page, Paragraph, Section } from '@/components/page';
import { StateLoading } from '@/components/states';
import { messages } from '@/core/i18n/messages.pt-BR';
import { discardDead, dismissPhotoNotice, isStale, listPhotoNotices, type PhotoNotice } from '@/core/sync/outbox';
import { theme } from '@/core/theme';
import { useTraining } from '../hooks';

const t = messages.training;
const entityName = (entity: string) => t.entities[entity] ?? t.otherEntity;

/** Tela de pendências: o que falta enviar, por tipo, e o que precisa de atenção, com o motivo. Lê só o aparelho. */
export function PendingList({ onOpenConsent, now = Date.now }: { onOpenConsent: () => void; now?: () => number }) {
  const training = useTraining();
  const [photos, setPhotos] = useState<PhotoNotice[]>([]);
  const store = training?.sync.store;
  const summary = training?.sync.summary;
  useEffect(() => {
    if (store) void listPhotoNotices(store).then(setPhotos, () => setPhotos([]));
  }, [store, summary]);

  if (!training || !summary) return <StateLoading />;
  const { flushNow, reload, engineState } = training.sync;
  const entries = Object.entries(summary.byEntity);

  return (
    <Page title={t.pendingTitle}>
      {summary.pending === 0 && summary.dead.length === 0 ? <Paragraph>{t.allSent}</Paragraph> : null}
      {entries.length > 0 ? (
        <View role="list" style={styles.list}>
          {entries.map(([entity, n]) => (
            <Text role="listitem" key={entity} style={styles.text}>{t.pendingByEntity(n, entityName(entity))}</Text>
          ))}
        </View>
      ) : null}
      {summary.pending > 0 ? <Button label={t.tryNow} busy={engineState.kind === 'sending'} onPress={() => void flushNow()} /> : null}
      {isStale(summary, now()) ? <Notice>{t.stale}</Notice> : null}
      {engineState.kind === 'needs-relogin' ? <Notice>{t.needsRelogin}</Notice> : null}
      {summary.heldByConsent > 0 ? (
        <View style={styles.box}>
          <Notice>{t.consentHeld}</Notice>
          <Button variant="secondary" label={t.openConsent} onPress={onOpenConsent} />
        </View>
      ) : null}
      {summary.unsupported > 0 ? <Notice>{t.unsupported}</Notice> : null}
      {photos.map((photo) => (
        <View key={photo.id} style={styles.box}>
          <Notice>{t.photoDropped}</Notice>
          <Button variant="secondary" label={t.understood} onPress={() => void dismissPhotoNotice(training.sync.store, photo.id).then(reload)} />
        </View>
      ))}
      {summary.dead.length > 0 ? (
        <Section title={t.deadTitle}>
          <Paragraph>{t.keptLocal}</Paragraph>
          <View role="list" style={styles.list}>
            {summary.dead.map((note) => (
              <View role="listitem" key={note.seq} style={styles.box}>
                <Text style={styles.text}>{t.deadItem(entityName(note.entity), t.reasons[note.reason] ?? t.reasons.servidor ?? '')}</Text>
                {note.reason === 'DUPLICATE_RESULT' ? <Text style={styles.text}>{t.duplicateKept}</Text> : null}
                <Button variant="secondary" label={t.discard} accessibilityLabel={t.discardLabel(entityName(note.entity))}
                  onPress={() => void discardDead(training.sync.store, note.seq).then(reload)} />
              </View>
            ))}
          </View>
        </Section>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  box: { gap: 8, padding: 12, borderWidth: 1, borderColor: theme.border, borderRadius: 4 },
  text: { fontSize: 16, lineHeight: 24, color: theme.text },
});

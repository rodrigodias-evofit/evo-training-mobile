import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { PrivateField } from '@/components/fields';
import { Alert, Notice, Page } from '@/components/page';
import { StateLoading } from '@/components/states';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { useTraining } from '../hooks';
import { PAIN_SAFETY_TEXT, reportPain } from '../pain';
import { PAIN_NOTE_MAX, painNoteOk } from '../validation';

const t = messages.training;

/**
 * "Senti dor" (L-4). O texto de segurança aparece sempre, primeiro.
 * Sem a autorização `health` concedida, a tela só mostra o texto e "Entendi": não há campo de nota e nada é gravado.
 */
export function PainForm({ sessionId, exerciseId, onClose }: { sessionId: string; exerciseId: string; onClose: () => void }) {
  const training = useTraining();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!training) return <StateLoading />;
  const { sync } = training;
  const granted = sync.pack?.consents.health === 'granted';

  async function send() {
    if (!painNoteOk(note)) return setError(t.fields.painNote);
    setError(null);
    setBusy(true);
    try {
      const result = await reportPain({ engine: { record: sync.record }, pack: sync.pack }, { sessionId, exerciseId, note: note.trim() === '' ? null : note });
      setSent(result.stored);
    } catch {
      setError(messages.state.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title={t.painTitle}>
      <View role="alert" style={styles.safety}><Text style={styles.safetyText}>{PAIN_SAFETY_TEXT}</Text></View>
      {granted && !sent ? (
        <>
          <PrivateField label={t.painNote} value={note} onChangeText={setNote} multiline maxLength={PAIN_NOTE_MAX + 1} />
          <Button label={t.painSend} busy={busy} onPress={() => void send()} />
        </>
      ) : null}
      {sent ? <Notice>{t.painSent}</Notice> : null}
      <Alert>{error}</Alert>
      <Button variant={granted && !sent ? 'secondary' : 'primary'} label={t.understood} onPress={onClose} />
    </Page>
  );
}

const styles = StyleSheet.create({
  safety: { padding: 12, borderWidth: 2, borderColor: theme.danger, borderRadius: theme.radius.md },
  safetyText: { fontSize: 16, lineHeight: 24, fontFamily: theme.font.semi, color: theme.text },
});

import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';

const t = messages.training.logout;

/** A pergunta da saída da conta. Só "Sair mesmo assim" apaga os registros. */
export function LeaveQuestion({ question, busy = false, onStay, onLeave }: { question: string; busy?: boolean; onStay: () => void; onLeave: () => void }) {
  return (
    <View role="alertdialog" aria-label={question} style={styles.box}>
      <Text style={styles.text}>{question}</Text>
      <Button label={t.stay} disabled={busy} onPress={onStay} />
      <Button variant="secondary" label={t.leave} busy={busy} onPress={onLeave} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8, padding: 12, borderWidth: 2, borderColor: theme.danger, borderRadius: theme.radius.md },
  text: { fontFamily: theme.font.body, fontSize: 15, lineHeight: 22, color: theme.text },
});

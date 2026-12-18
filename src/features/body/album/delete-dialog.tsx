import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/button';
import { Notice } from '@/components/page';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';

const t = messages.album;

/**
 * Confirmação de apagar, com o número de fotos. `count` nulo: o álbum inteiro, quando o aparelho não sabe quantas fotos há
 * (por exemplo, com a autorização revogada, a cópia local já foi apagada).
 */
export function DeleteDialog({ count, busy = false, onConfirm, onCancel }: {
  count: number | null;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <View role="alert" style={styles.box}>
      <Notice>{t.removeQuestion(count)}</Notice>
      <Button label={t.removeConfirm} busy={busy} busyLabel={t.removing} onPress={onConfirm} />
      <Button variant="secondary" label={t.cancel} disabled={busy} onPress={onCancel} />
    </View>
  );
}

const styles = StyleSheet.create({ box: { gap: 8, padding: 12, borderWidth: 1, borderColor: theme.border, borderRadius: 4 } });

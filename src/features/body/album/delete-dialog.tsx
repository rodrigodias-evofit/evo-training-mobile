import { GlassCard } from '@/components/ginga';
import { Button } from '@/components/button';
import { Notice } from '@/components/page';
import { messages } from '@/core/i18n/messages.pt-BR';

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
    <GlassCard role="alert">
      <Notice>{t.removeQuestion(count)}</Notice>
      <Button label={t.removeConfirm} busy={busy} busyLabel={t.removing} onPress={onConfirm} />
      <Button variant="secondary" label={t.cancel} disabled={busy} onPress={onCancel} />
    </GlassCard>
  );
}

import { useCallback, useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Alert, LinkRow, Notice, Paragraph, Section } from '@/components/page';
import { limitedText, useLoad } from '@/components/request';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { valueText } from './result-parse';
import type { WodApi } from './wod-api';

const t = messages.wod;

interface BoardPanelProps {
  api: Pick<WodApi, 'board'>;
  wodId: string;
  /** Muda quando o envio termina ou a internet volta: o quadro lê de novo. */
  refreshKey: string;
  onOpenSheet: () => void;
}

/** Quadro da turma. Precisa de internet. A regra de quem aparece é da API: o aluno vê o próprio e quem ativou a opção. */
export function BoardPanel({ api, wodId, refreshKey, onOpenSheet }: BoardPanelProps) {
  const load = useCallback(() => api.board(wodId), [api, wodId]);
  const { state, reload } = useLoad(load);
  const lastKey = useRef(refreshKey);
  useEffect(() => {
    if (lastKey.current === refreshKey) return;
    lastKey.current = refreshKey;
    void reload();
  }, [refreshKey, reload]);

  let body;
  if (state.status === 'loading') body = <Notice>{state.slow ? messages.state.loadingSlow : messages.state.loading}</Notice>;
  else if (state.status === 'failed') {
    const { failure, retryAfterSec } = state.refusal;
    body = failure === 'offline'
      ? <Notice>{t.boardOffline}</Notice>
      : <Alert>{failure === 'limited' ? limitedText(retryAfterSec) : failure === 'forbidden' ? messages.state.forbidden : messages.state.error}</Alert>;
  } else if (state.data.groups.every((group) => group.entries.length === 0)) body = <Paragraph>{t.boardEmpty}</Paragraph>;
  else {
    body = state.data.groups.filter((group) => group.entries.length > 0).map((group) => (
      <View key={`${group.scale}:${group.resultKind}`} style={styles.group}>
        <Text role="heading" style={styles.groupTitle}>{t.boardGroup(t.scales[group.scale], t.kinds[group.resultKind])}</Text>
        <View role="list" style={styles.list}>
          {/* O aluno não recebe o id dos colegas (athleteId null): a chave usa escala, tipo, posição e a ordem da linha. */}
          {group.entries.map((entry, index) => (
            <Text role="listitem" key={`${group.scale}:${group.resultKind}:${entry.position}:${index}`} style={[styles.text, entry.isMe && styles.me]}>
              {t.boardEntry(entry.position, entry.isMe ? t.boardMe : entry.athleteName ?? t.boardHidden,
                valueText({ scale: group.scale, resultKind: group.resultKind, timeMs: entry.timeMs, rounds: entry.rounds, extraReps: entry.extraReps, loadKg: entry.loadKg }))}
            </Text>
          ))}
        </View>
      </View>
    ));
  }

  return (
    <Section title={t.boardTitle}>
      {body}
      <Button variant="secondary" label={t.boardReload} busy={state.status === 'loading'} onPress={() => void reload()} />
      <Paragraph>{t.boardOptIn}</Paragraph>
      <LinkRow label={t.openSheet} onPress={onOpenSheet} />
    </Section>
  );
}

const styles = StyleSheet.create({
  group: { gap: 4 },
  groupTitle: { fontSize: 15, fontFamily: theme.font.semi, color: theme.text },
  list: { gap: 4 },
  text: { fontFamily: theme.font.body, fontSize: 15, lineHeight: 22, color: theme.text },
  me: { fontFamily: theme.font.bold },
});

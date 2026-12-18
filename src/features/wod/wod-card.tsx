import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Paragraph } from '@/components/page';
import { formatDate, formatDistance, formatDuration } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, TOUCH_TARGET } from '@/core/theme';
import { formatTexts } from '@/features/training';
import type { AthleteWod } from './wod-api';

const t = messages.wod;

type Block = AthleteWod['blocks'][number];
type Movement = Block['movements'][number];

/** "AMRAP 12" ou "For Time". */
export const formatName = (wod: Pick<AthleteWod, 'format' | 'formatParams'>) => formatTexts(wod)?.name ?? wod.format;

/** Linha da lista: título, formato, data e o selo "Resultado registrado". */
export function WodCard({ wod, recorded, onOpen }: { wod: AthleteWod; recorded: boolean; onOpen: () => void }) {
  const details = [formatName(wod), wod.publishedAt ? t.publishedOn(formatDate(wod.publishedAt)) : null, recorded ? t.recorded : null].filter(Boolean);
  return (
    <Pressable role="link" accessibilityLabel={[t.open(wod.title), ...details].join('. ')} onPress={onOpen} style={styles.card}>
      <View style={styles.cardText}>
        <Text style={styles.title}>{wod.title}</Text>
        <Text style={styles.detail}>{[formatName(wod), wod.publishedAt ? t.publishedOn(formatDate(wod.publishedAt)) : null].filter(Boolean).join(' · ')}</Text>
        {recorded ? <Text style={styles.badge}>{t.recorded}</Text> : null}
      </View>
      <Text aria-hidden style={styles.arrow}>›</Text>
    </Pressable>
  );
}

function amount({ reps, durationSec, distanceM, calories }: Movement): string | null {
  const parts = [
    reps === null ? null : messages.week.reps(reps),
    durationSec === null ? null : formatDuration(durationSec),
    distanceM === null ? null : formatDistance(distanceM),
    calories === null ? null : messages.week.calories(calories),
  ].filter((text) => text !== null);
  return parts.length > 0 ? parts.join(messages.week.and) : null;
}

function MovementRow({ movement }: { movement: Movement }) {
  const how = amount(movement);
  const scaled = [movement.scaledExerciseName, movement.scaledText].filter(Boolean).join(' · ');
  return (
    <View role="listitem" style={styles.movement}>
      <Text style={styles.strong}>{how ? `${movement.exerciseName}: ${how}` : movement.exerciseName}</Text>
      {movement.rxText ? <Text style={styles.text}>{t.rx(movement.rxText)}</Text> : null}
      {scaled ? <Text style={styles.text}>{t.scaled(scaled)}</Text> : null}
    </View>
  );
}

/** O WOD inteiro: título, formato, tempo limite, modalidade, blocos com Rx e escalado, e o rodapé da divisão. */
export function WodContent({ wod }: { wod: AthleteWod }) {
  const format = formatTexts(wod);
  const facts = [
    wod.timeCapSec === null ? null : t.timeCap(formatDuration(wod.timeCapSec)),
    t.modality[wod.modality] ?? null,
    wod.pairSplit ? t.pairSplit[wod.pairSplit] ?? null : null,
    wod.cohortName ? t.cohort(wod.cohortName) : null,
  ].filter((text): text is string => typeof text === 'string');
  return (
    <View style={styles.content}>
      <Text role="heading" style={styles.heading}>{wod.title}</Text>
      <Text style={styles.strong}>{format?.name ?? wod.format}</Text>
      {format?.help ? <Paragraph>{format.help}</Paragraph> : null}
      {facts.map((fact) => <Text key={fact} style={styles.text}>{fact}</Text>)}
      {wod.blocks.toSorted((a, b) => a.position - b.position).map((block, index) => (
        <View key={block.id} style={styles.block}>
          <Text role="heading" style={styles.blockTitle}>{block.title ?? t.block(index + 1)}</Text>
          {block.description ? <Paragraph>{block.description}</Paragraph> : null}
          <View role="list" style={styles.list}>
            {block.movements.toSorted((a, b) => a.position - b.position).map((movement) => <MovementRow key={movement.id} movement={movement} />)}
          </View>
        </View>
      ))}
      {wod.footerSplit ? <Paragraph>{wod.footerSplit}</Paragraph> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: TOUCH_TARGET, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    paddingVertical: 12, borderBottomWidth: 1, borderColor: theme.border,
  },
  cardText: { flex: 1, gap: 2 },
  title: { fontSize: 16, fontWeight: '600', color: theme.text },
  detail: { fontSize: 14, color: theme.textMuted },
  badge: { fontSize: 14, fontWeight: '600', color: theme.text },
  arrow: { fontSize: 20, color: theme.textMuted },
  content: { gap: 8 },
  heading: { fontSize: 24, fontWeight: '700', color: theme.text },
  block: { gap: 6, paddingTop: 12, borderTopWidth: 1, borderColor: theme.border },
  blockTitle: { fontSize: 16, fontWeight: '700', color: theme.text },
  list: { gap: 8 },
  movement: { gap: 2 },
  strong: { fontSize: 16, fontWeight: '600', color: theme.text },
  text: { fontSize: 16, lineHeight: 24, color: theme.text },
});

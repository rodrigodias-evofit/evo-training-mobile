import { DayCard, GlassCard, SectionLabel } from '@/components/ginga';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Paragraph } from '@/components/page';
import { formatDate, formatDistance, formatDuration } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, type } from '@/core/theme';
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
    <GlassCard style={styles.tile}>
      <Pressable role="link" accessibilityLabel={[t.open(wod.title), ...details].join('. ')} onPress={onOpen} style={styles.card}>
        <View style={styles.cardText}>
          <Text style={styles.title}>{wod.title}</Text>
          <Text style={styles.detail}>{[formatName(wod), wod.publishedAt ? t.publishedOn(formatDate(wod.publishedAt)) : null].filter(Boolean).join(' · ')}</Text>
          {recorded ? <Text style={styles.badge}>{t.recorded}</Text> : null}
        </View>
        <Text aria-hidden style={styles.arrow}>›</Text>
      </Pressable>
    </GlassCard>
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
    <GlassCard role="listitem">
      <Text style={styles.strong}>{how ? `${movement.exerciseName}: ${how}` : movement.exerciseName}</Text>
      {movement.rxText ? <Text style={styles.text}>{t.rx(movement.rxText)}</Text> : null}
      {scaled ? <Text style={styles.text}>{t.scaled(scaled)}</Text> : null}
    </GlassCard>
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
      <DayCard badge={format?.name ?? wod.format} title={wod.title} />
      {format?.help ? <Paragraph>{format.help}</Paragraph> : null}
      {facts.map((fact) => <Text key={fact} style={styles.text}>{fact}</Text>)}
      {wod.blocks.toSorted((a, b) => a.position - b.position).map((block, index) => (
        <View key={block.id} style={styles.block}>
          <SectionLabel title={block.title ?? t.block(index + 1)} detail={messages.week.exercises(block.movements.length)} />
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
  tile: { padding: 0 },
  card: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 16 },
  cardText: { flex: 1, gap: 5 },
  title: type.name,
  detail: type.detail,
  badge: { ...type.detail, fontFamily: theme.font.bold, color: theme.accent },
  arrow: { fontFamily: theme.font.medium, fontSize: 24, color: theme.text },
  content: { gap: 12 },
  block: { gap: 10, paddingTop: 12 },
  list: { gap: 12 },
  strong: type.name,
  text: type.body,
});

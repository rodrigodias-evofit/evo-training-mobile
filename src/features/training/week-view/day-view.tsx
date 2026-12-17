import { useState, type ReactNode } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Alert } from '@/components/page';
import { formatDay, formatWeekday } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { videoSearchUrl } from '@/core/video-search';
import type { AthleteBlock, AthleteItem } from './api';
import { hasWorkout, partsOf, type PlanDay } from './plan';
import { amountText, formatTexts, loadTexts } from './prescription';
import { useWeek } from './week-provider';

interface DayProps {
  day: PlanDay;
  isToday: boolean;
  /** `short`: sem nota, sem vídeo e sem a explicação do formato. Serve à lista da semana, que abre o dia completo. */
  short?: boolean;
  children?: ReactNode;
}

/** Um dia de treino, só para leitura. */
export function DayView({ day, isToday, short = false, children }: DayProps) {
  const { dayIndex, date, title } = day;
  const parts = partsOf(day);
  return (
    <View style={[styles.day, isToday && styles.today]}>
      {isToday ? <Text style={styles.badge}>{messages.week.todayBadge}</Text> : null}
      <Text role="heading" style={styles.heading}>
        {date ? messages.week.dayOn(dayIndex, formatWeekday(date), formatDay(date)) : messages.week.day(dayIndex)}
      </Text>
      {title ? <Text style={styles.title}>{title}</Text> : null}
      {hasWorkout(day) ? null : <Text style={styles.text}>{messages.week.noWorkout}</Text>}
      {parts.map(({ part, blocks }) => (
        <View key={part} style={styles.part}>
          {parts.length > 1 || part > 1 ? <Text role="heading" style={styles.title}>{messages.week.part(part)}</Text> : null}
          {blocks.map((block) => <BlockView key={block.id} block={block} short={short} />)}
        </View>
      ))}
      {children}
    </View>
  );
}

function BlockView({ block, short }: { block: AthleteBlock; short: boolean }) {
  const kind = messages.week.kinds[block.kind];
  const format = formatTexts(block);
  return (
    <View style={styles.block}>
      <Text role="heading" style={styles.blockTitle}>{block.title ?? kind}</Text>
      {block.title && block.title !== kind ? <Text style={styles.detail}>{kind}</Text> : null}
      {format ? <Text style={styles.strong}>{format.name}</Text> : null}
      {format?.help && !short ? <Text style={styles.detail}>{format.help}</Text> : null}
      {block.description ? <Text style={styles.text}>{block.description}</Text> : null}
      <View role="list" style={styles.items}>
        {[...block.items].sort((a, b) => a.position - b.position).map((item) => <ItemView key={item.id} item={item} short={short} />)}
      </View>
    </View>
  );
}

function ItemView({ item, short }: { item: AthleteItem; short: boolean }) {
  const { marks } = useWeek();
  const amount = amountText(item);
  return (
    <View role="listitem" style={styles.item}>
      <Text style={styles.strong}>{item.exerciseName}</Text>
      {amount ? <Text style={styles.text}>{amount}</Text> : null}
      {loadTexts(item, marks).map((text) => <Text key={text} style={styles.text}>{text}</Text>)}
      {item.note && !short ? <Text style={styles.text}>{messages.week.note(item.note)}</Text> : null}
      {item.videoQuery && !short ? <VideoButton query={item.videoQuery} name={item.exerciseName} /> : null}
    </View>
  );
}

/** O vídeo abre fora do aplicativo e precisa de internet. */
function VideoButton({ query, name }: { query: string; name: string }) {
  const { state } = useWeek();
  const [failed, setFailed] = useState(false);
  const offline = state.status === 'ready' && state.outdated === 'offline';
  async function open() {
    setFailed(false);
    await Linking.openURL(videoSearchUrl(query)).catch(() => setFailed(true));
  }
  return (
    <>
      <View style={styles.video}>
        <Button
          variant="secondary" disabled={offline} onPress={() => void open()}
          label={offline ? messages.week.videoOffline : messages.week.video}
          accessibilityLabel={offline ? messages.week.videoOfflineLabel(name) : messages.week.videoLabel(name)}
        />
      </View>
      <Alert>{failed ? messages.week.videoFailed : null}</Alert>
    </>
  );
}

const styles = StyleSheet.create({
  day: { gap: 8, padding: 12, borderWidth: 1, borderColor: theme.border, borderRadius: 4 },
  today: { borderWidth: 3, borderColor: theme.text },
  badge: {
    alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4,
    fontSize: 14, fontWeight: '700', color: theme.accentFg, backgroundColor: theme.text,
  },
  heading: { fontSize: 18, fontWeight: '600', color: theme.text },
  title: { fontSize: 16, fontWeight: '600', color: theme.text },
  part: { gap: 12, paddingTop: 8 },
  block: { gap: 4, paddingTop: 12, borderTopWidth: 1, borderColor: theme.border },
  blockTitle: { fontSize: 16, fontWeight: '700', color: theme.text },
  items: { gap: 12, paddingTop: 4 },
  item: { gap: 2 },
  strong: { fontSize: 16, fontWeight: '600', color: theme.text },
  text: { fontSize: 16, lineHeight: 24, color: theme.text },
  detail: { fontSize: 14, lineHeight: 20, color: theme.textMuted },
  video: { alignSelf: 'flex-start', maxWidth: '100%', paddingTop: 4 },
});

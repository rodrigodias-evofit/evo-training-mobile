import { useState, type ReactNode } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Alert } from '@/components/page';
import { formatDay, formatWeekday } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { hardShadow, theme, type } from '@/core/theme';
import { videoSearchUrl } from '@/core/video-search';
import { Chip, DayCard, GlassCard, ProgressBar, SectionLabel } from '@/components/ginga';
import { Exercise } from '../components/exercise';
import { completedItems, useDayProgress } from '../components/progress';
import type { AthleteBlock } from './api';
import { hasWorkout, partsOf, type PlanDay } from './plan';
import { formatTexts } from './prescription';
import { useWeek } from './week-provider';

const t = messages.week;
interface DayProps {
  day: PlanDay;
  isToday: boolean;
  short?: boolean;
  completed?: Set<string>;
  minutes?: number | null;
  children?: ReactNode;
}

export function TodayWorkout({ day, versionId, children }: { day: PlanDay; versionId: string; children?: ReactNode }) {
  const { sets, minutes } = useDayProgress(versionId, day.dayIndex);
  const completed = completedItems(day.blocks.flatMap((block) => block.items), sets);
  return <DayView day={day} isToday completed={completed} minutes={minutes}>{children}</DayView>;
}

export function DayView({ day, isToday, short, completed, minutes, children }: DayProps) {
  const { dayIndex, date, title } = day;
  const heading = date ? t.dayOn(dayIndex, formatWeekday(date), formatDay(date)) : t.day(dayIndex);
  const count = day.blocks.reduce((sum, block) => sum + block.items.length, 0);
  const parts = partsOf(day);
  const content = parts.map(({ part, blocks }) => (
    <View key={part} style={styles.part}>
      {parts.length > 1 || part > 1 ? <SectionLabel title={t.part(part)} /> : null}
      {blocks.map((block) => <BlockView key={block.id} block={block} short={short} completed={completed} />)}
    </View>
  ));

  if (short) {
    const summary = (
      <>
        {isToday ? <Chip>{t.todayBadge}</Chip> : null}
        <Text role="heading" style={type.name}>{heading}</Text>
        {title && !day.blocks.some((block) => (block.title ?? t.kinds[block.kind]) === title)
          ? <Text style={type.name}>{title}</Text> : null}
        {!hasWorkout(day) ? <Text style={type.detail}>{t.noWorkout}</Text> : null}
        {content}
        {children}
      </>
    );
    return hasWorkout(day) ? <GlassCard focused={isToday}>{summary}</GlassCard>
      : <View style={[styles.rest, isToday && hardShadow]}>{summary}</View>;
  }

  return (
    <View style={styles.day}>
      <DayCard badge={completed ? [t.day(dayIndex), title].filter(Boolean).join(' · ') : heading}
        detail={minutes ? t.approxMinutes(minutes) : undefined}
        title={completed ? t.todayTitle : title || t.dayTitle} label={heading}>
        {completed && count > 0 ? (
          <ProgressBar value={Math.round(100 * completed.size / count)} label={t.progress(completed.size, count)} />
        ) : null}
        {children}
      </DayCard>
      {content}
    </View>
  );
}

function BlockView({ block, short, completed }: { block: AthleteBlock; short?: boolean; completed?: Set<string> }) {
  const kind = t.kinds[block.kind];
  const defaultTitle = block.kind === 'accessory' ? t.accessories : kind;
  const title = block.title || defaultTitle;
  const format = formatTexts(block);
  return (
    <View style={styles.block}>
      <SectionLabel title={title} detail={block.items.length ? t.exercises(block.items.length) : undefined} />
      {title !== kind && title !== defaultTitle ? <Text style={type.detail}>{kind}</Text> : null}
      {format ? <Text style={type.name}>{format.name}</Text> : null}
      {format?.help && !short ? <Text style={type.detail}>{format.help}</Text> : null}
      {block.description ? <Text style={type.body}>{block.description}</Text> : null}
      <View role="list" style={styles.items}>
        {[...block.items].sort((a, b) => a.position - b.position).map((item) => {
          const exercise = (
            <Exercise item={item} compact={short} done={completed?.has(item.id)}
              video={item.videoQuery && !short ? <VideoButton query={item.videoQuery} name={item.exerciseName} /> : null} />
          );
          return short ? <View key={item.id} role="listitem" style={styles.summary}>{exercise}</View>
            : <GlassCard key={item.id} role="listitem">{exercise}</GlassCard>;
        })}
      </View>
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
          variant="link" href={videoSearchUrl(query)} disabled={offline} onPress={() => void open()}
          label={offline ? messages.week.videoOffline : messages.week.video.toLowerCase()}
          accessibilityLabel={offline ? messages.week.videoOfflineLabel(name) : messages.week.videoLabel(name)}
        />
      </View>
      <Alert>{failed ? messages.week.videoFailed : null}</Alert>
    </>
  );
}

const styles = StyleSheet.create({
  day: { gap: 26 },
  rest: { gap: 6, padding: 15, borderRadius: theme.radius.md, borderWidth: theme.borderWidth, borderColor: theme.line, backgroundColor: theme.surface },
  part: { gap: 22 },
  block: { gap: 10 },
  items: { gap: 12 },
  summary: { borderTopWidth: 1, borderColor: theme.line, paddingTop: 10 },
  video: { maxWidth: '100%', marginVertical: -12 },
});

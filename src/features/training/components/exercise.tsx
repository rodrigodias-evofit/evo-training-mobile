import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CheckMark } from '@/components/ginga';
import { formatKg } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { type } from '@/core/theme';
import type { AthleteItem } from '../week-view/api';
import { amountText, loadTexts } from '../week-view/prescription';
import { useWeek } from '../week-view/week-provider';

const t = messages.week;

export function Exercise({ item, done, compact, video, action }: {
  item: AthleteItem; done?: boolean; compact?: boolean; video?: ReactNode; action?: { label: string; onPress: () => void };
}) {
  const { marks } = useWeek();
  const kg = item.loadKind === 'kg' && item.loadValue !== null ? formatKg(item.loadValue) : null;
  const details = loadTexts(item, marks).slice(kg ? 1 : 0);
  const amount = amountText(item);
  const simple = item.sets !== null && item.reps !== null && !item.perSide &&
    item.durationSec === null && item.distanceM === null && item.calories === null;
  return (
    <View style={styles.group}>
      <View style={styles.row}>
        {action ? (
          <Pressable role="button" accessibilityLabel={action.label} style={styles.action} onPress={action.onPress}>
            <CheckMark checked={false} />
          </Pressable>
        ) : done !== undefined ? <CheckMark checked={done} /> : null}
        <View style={styles.info}>
          <Text style={type.name} accessibilityLabel={done ? `${item.exerciseName}. ${t.completed}` : undefined}>{item.exerciseName}</Text>
          <View style={styles.meta}>
            {amount ? <Text accessibilityLabel={amount} style={styles.amount}>{simple ? `${item.sets} × ${item.reps}` : amount}</Text> : null}
            {amount && video ? <Text aria-hidden style={type.small}>·</Text> : null}
            {video}
          </View>
        </View>
        {kg ? <Text accessibilityLabel={t.load(kg)} style={styles.load}>{kg}</Text> : null}
      </View>
      {details.map((text) => <Text key={text} style={type.detail}>{text}</Text>)}
      {item.note && !compact ? <Text style={type.detail}>{t.note(item.note)}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  action: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  group: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  info: { flexGrow: 1, flexBasis: 114, minWidth: 0, gap: 3 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 4 },
  amount: { ...type.small, flexShrink: 1 },
  load: { ...type.load, maxWidth: '100%', textAlign: 'right', marginLeft: 'auto', fontVariant: ['tabular-nums'] },
});

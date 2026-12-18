import type { ReactNode } from 'react';
import { Platform, StyleSheet, Text, View, type ViewProps } from 'react-native';
import { card, hardShadow, theme, type } from '@/core/theme';
import { Frost, frostStyle } from './frost';

export function GlassCard({ children, style, focused, hero, ...props }: ViewProps & { focused?: boolean; hero?: boolean }) {
  return (
    <View {...props} style={[styles.card, hero && styles.hero, (hero || focused) && hardShadow, style]}>
      <Frost radius={theme.blur.card} color={hero ? theme.hero : theme.glass} />
      {children}
    </View>
  );
}

export function Chip({ children, neutral }: { children: string; neutral?: boolean }) {
  return <Text style={[styles.chip, neutral && styles.neutral]}>{children}</Text>;
}

export function SectionLabel({ title, detail }: { title: string; detail?: string }) {
  return (
    <View style={styles.line}>
      <Text role="heading" style={styles.section}>{title}</Text>
      {detail ? <Text style={type.small}>{detail}</Text> : null}
    </View>
  );
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.progress} role="progressbar" accessibilityLabel={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <View style={styles.line}>
        <Text style={styles.caption}>{label}</Text>
        <Text style={styles.caption}>{value}%</Text>
      </View>
      <View style={styles.track}><View style={[styles.fill, { width: `${value}%` }]} /></View>
    </View>
  );
}

export function CheckMark({ checked }: { checked: boolean }) {
  return (
    <View aria-hidden style={[styles.check, checked && styles.done]}>
      {checked ? <View style={styles.tick} /> : null}
    </View>
  );
}

export function DayCard({ badge, title, detail, children, label }: {
  badge: string; title: string; detail?: string; children?: ReactNode; label?: string;
}) {
  return (
    <GlassCard hero>
      <View style={styles.line}>
        <Chip>{badge}</Chip>
        {detail ? <Text style={styles.caption}>{detail}</Text> : null}
      </View>
      <Text role="heading" accessibilityLabel={label} style={type.hero}>{title}</Text>
      {children}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: { ...card, backgroundColor: Platform.OS === 'web' ? theme.glass : 'transparent', ...frostStyle(theme.blur.card), overflow: 'hidden' },
  hero: { padding: 20, borderWidth: 0, backgroundColor: Platform.OS === 'web' ? theme.hero : 'transparent', borderRadius: theme.radius.lg, gap: 15 },
  section: { ...type.section, flexShrink: 1, minWidth: 0, maxWidth: '100%' },
  chip: {
    ...type.chip, color: theme.text, backgroundColor: theme.yellow, alignSelf: 'flex-start', maxWidth: '100%',
    borderRadius: theme.radius.pill, overflow: 'hidden', paddingHorizontal: 12, paddingVertical: 6,
  },
  neutral: { backgroundColor: theme.surface, borderWidth: theme.borderWidth, borderColor: theme.line, color: theme.textMuted },
  line: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6 },
  progress: { gap: 7 },
  caption: { ...type.detail, color: theme.mutedDark, flexShrink: 1 },
  track: { height: 6, borderRadius: theme.radius.pill, backgroundColor: theme.track, overflow: 'hidden' },
  fill: { height: 6, borderRadius: theme.radius.pill, backgroundColor: theme.yellow },
  check: {
    width: 26, height: 26, borderWidth: 2, borderColor: theme.disabled, borderRadius: theme.radius.pill,
    alignItems: 'center', justifyContent: 'center',
  },
  done: { backgroundColor: theme.accent, borderColor: theme.accent },
  tick: { width: 8, height: 13, marginBottom: 3, borderBottomWidth: 2, borderRightWidth: 2, borderColor: theme.surface, transform: [{ rotate: '45deg' }] },
});

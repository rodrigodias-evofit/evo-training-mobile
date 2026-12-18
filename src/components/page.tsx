import { ChevronRight, Dumbbell } from 'lucide-react-native';
import { GlassCard, SectionLabel } from './ginga';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, TOUCH_TARGET, type } from '@/core/theme';

/** Formulário sem cabeçalho, no meio da tela: login, convite e redefinição de senha. */
export function FormPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ScrollView contentContainerStyle={[styles.page, styles.centered]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <GlassCard style={styles.form}>
        <View style={styles.brand}>
          <View style={styles.mark}><Dumbbell size={22} aria-hidden color={theme.text} /></View>
          <Text style={styles.brandName}>{messages.app.name}</Text>
        </View>
        <Text role="heading" style={styles.title}>{title}</Text>
        {children}
      </GlassCard>
    </ScrollView>
  );
}

/** Tela com conteúdo que rola. */
export function Page({ title, subtitle, children }: { title?: string; subtitle?: string; children: ReactNode }) {
  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      {title ? (
        <View style={styles.heading}>
          <Text role="heading" style={styles.title}>{title}</Text>
          {subtitle ? <Text style={type.detail}>{subtitle}</Text> : null}
        </View>
      ) : null}
      {children}
    </ScrollView>
  );
}

/** Estado de tela inteira com uma saída embaixo. */
export const StatePage = ({ children, footer }: { children: ReactNode; footer: ReactNode }) => (
  <View style={styles.full}>
    {children}
    <View style={styles.footer}>{footer}</View>
  </View>
);

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <SectionLabel title={title} />
      {children}
    </View>
  );
}

export const Paragraph = ({ children }: { children: string }) => <Text style={styles.text}>{children}</Text>;

export const Notice = ({ children }: { children: string }) => (
  <Text role="status" accessibilityLiveRegion="polite" style={styles.text}>{children}</Text>
);

export const Alert = ({ children }: { children: string | null | undefined }) =>
  children ? <Text role="alert" accessibilityLiveRegion="assertive" style={styles.error}>{children}</Text> : null;

export const SlowNotice = ({ slow }: { slow: boolean }) => (slow ? <Notice>{messages.account.slow}</Notice> : null);

interface LinkRowProps {
  inline?: boolean;
  label: string;
  /** Texto ao lado do nome, como o estado de uma autorização. */
  badge?: string;
  detail?: string;
  onPress: () => void;
}

/** Linha de menu que abre outra tela. */
export function LinkRow({ label, badge, detail, onPress, inline }: LinkRowProps) {
  const row = (
    <Pressable role="link" accessibilityLabel={[label, badge, detail].filter(Boolean).join('. ')} onPress={onPress}
      style={({ pressed }) => [styles.row, inline && styles.compact, pressed && styles.pressed]}>
      <View style={styles.rowText}>
        <Text style={inline ? styles.link : type.name}>{label}</Text>
        {badge ? <Text style={styles.badge}>{badge}</Text> : null}
        {detail ? <Text style={type.detail}>{detail}</Text> : null}
      </View>
      <ChevronRight aria-hidden size={20} color={inline ? theme.blue : theme.text} />
    </Pressable>
  );
  return inline ? row : <GlassCard style={styles.tile}>{row}</GlassCard>;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 24, paddingBottom: 32, gap: 18 },
  centered: { maxWidth: 480, justifyContent: 'center' },
  form: { padding: 18, gap: 16 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 16, borderBottomWidth: 1, borderColor: theme.line },
  mark: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.sm, backgroundColor: theme.yellow },
  brandName: { ...type.screen, fontSize: 18, flexShrink: 1 },
  full: { flex: 1 },
  footer: { padding: 24, gap: 12 },
  heading: { gap: 2 },
  section: { gap: 12 },
  title: type.screen,
  text: type.body,
  error: { ...type.detail, fontSize: 14, color: theme.danger },
  tile: { padding: 0, marginBottom: 10 },
  row: {
    minHeight: 56, minWidth: TOUCH_TARGET, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', gap: 12, paddingVertical: 12, paddingHorizontal: 15,
  },
  pressed: { backgroundColor: theme.tintBlue },
  compact: { minHeight: TOUCH_TARGET, paddingVertical: 0, paddingHorizontal: 0, alignSelf: 'flex-start' },
  rowText: { flexShrink: 1, gap: 3 },
  link: { ...type.name, fontSize: 13, color: theme.blue },
  badge: { ...type.detail, fontFamily: theme.font.semi },
});

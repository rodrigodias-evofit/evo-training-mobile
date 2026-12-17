import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, TOUCH_TARGET } from '@/core/theme';

/** Formulário sem cabeçalho, no meio da tela: login, convite e redefinição de senha. */
export function FormPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ScrollView contentContainerStyle={[styles.page, styles.centered]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Text role="heading" style={styles.title}>{title}</Text>
      {children}
    </ScrollView>
  );
}

/** Tela com conteúdo que rola. */
export function Page({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      {title ? <Text role="heading" style={styles.title}>{title}</Text> : null}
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
      <Text role="heading" style={styles.sectionTitle}>{title}</Text>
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
  label: string;
  /** Texto ao lado do nome, como o estado de uma autorização. */
  badge?: string;
  detail?: string;
  onPress: () => void;
}

/** Linha de menu que abre outra tela. */
export function LinkRow({ label, badge, detail, onPress }: LinkRowProps) {
  return (
    <Pressable role="link" accessibilityLabel={[label, badge, detail].filter(Boolean).join('. ')} onPress={onPress} style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        {badge ? <Text style={styles.badge}>{badge}</Text> : null}
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
      <Text aria-hidden style={styles.arrow}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, width: '100%', maxWidth: 640, alignSelf: 'center', padding: 24, gap: 16, backgroundColor: theme.background },
  centered: { maxWidth: 480, justifyContent: 'center' },
  full: { flex: 1, backgroundColor: theme.background },
  footer: { padding: 24, gap: 12 },
  section: { gap: 8 },
  title: { fontSize: 24, fontWeight: '700', color: theme.text },
  sectionTitle: { fontSize: 18, fontWeight: '600', color: theme.text },
  text: { fontSize: 16, lineHeight: 24, color: theme.text },
  error: { fontSize: 14, color: theme.danger },
  row: {
    minHeight: TOUCH_TARGET, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    paddingVertical: 12, borderBottomWidth: 1, borderColor: theme.border,
  },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { fontSize: 16, color: theme.text },
  badge: { fontSize: 14, fontWeight: '600', color: theme.textMuted },
  detail: { fontSize: 14, color: theme.textMuted },
  arrow: { fontSize: 20, color: theme.textMuted },
});

import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, TOUCH_TARGET } from '@/core/theme';

/** Peças dos formulários sem sessão: login, convite e redefinição de senha. */
export function FormPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Text role="heading" style={styles.title}>{title}</Text>
      {children}
    </ScrollView>
  );
}

export const Paragraph = ({ children }: { children: string }) => <Text style={styles.text}>{children}</Text>;

export const Notice = ({ children }: { children: string }) => (
  <Text role="status" accessibilityLiveRegion="polite" style={styles.text}>{children}</Text>
);

export const Alert = ({ children }: { children: string | null }) =>
  children ? <Text role="alert" accessibilityLiveRegion="assertive" style={styles.error}>{children}</Text> : null;

interface FieldProps extends Omit<TextInputProps, 'style' | 'accessibilityLabel' | 'accessibilityHint'> {
  label: string;
  help?: string;
  error?: string | null;
}

export function Field({ label, help, error = null, ...input }: FieldProps) {
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        {...input}
        accessibilityLabel={label}
        accessibilityHint={error ?? help}
        style={[styles.input, error ? styles.inputError : null]}
      />
      {help ? <Text style={styles.help}>{help}</Text> : null}
      <Alert>{error}</Alert>
    </View>
  );
}

/** Campo do código do convite ou da redefinição. O aparelho não o guarda para sugerir depois. */
export const CodeField = (props: Omit<FieldProps, 'autoComplete'>) => (
  <Field {...props} autoComplete="off" importantForAutofill="no" textContentType="none" spellCheck={false} />
);

interface ButtonProps {
  label: string;
  /** Texto visível enquanto a ação corre. O rótulo lido continua o mesmo. */
  busyLabel?: string;
  busy?: boolean;
  onPress: () => void;
}

export function SubmitButton({ label, busyLabel = label, busy = false, onPress }: ButtonProps) {
  return (
    <Pressable role="button" accessibilityLabel={label} aria-busy={busy} aria-disabled={busy} disabled={busy} onPress={onPress} style={[styles.button, styles.primary]}>
      <Text style={styles.primaryText}>{busy ? busyLabel : label}</Text>
    </Pressable>
  );
}

export function LinkButton({ label, busy = false, onPress }: Omit<ButtonProps, 'busyLabel'>) {
  return (
    <Pressable role="button" accessibilityLabel={label} aria-disabled={busy} disabled={busy} onPress={onPress} style={styles.button}>
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

export function Checkbox({ label, text, checked, onToggle }: { label: string; text: string; checked: boolean; onToggle: () => void }) {
  return (
    <Pressable role="checkbox" aria-checked={checked} accessibilityLabel={label} onPress={onToggle} style={styles.check}>
      <View style={[styles.box, checked && styles.boxOn]}>{checked ? <Text style={styles.mark}>✓</Text> : null}</View>
      <Text style={styles.checkText}>{text}</Text>
    </Pressable>
  );
}

/** Estado de tela inteira com uma saída embaixo. */
export const StatePage = ({ children, footer }: { children: ReactNode; footer: ReactNode }) => (
  <View style={styles.full}>
    {children}
    <View style={styles.footer}>{footer}</View>
  </View>
);

export const SlowNotice = ({ slow }: { slow: boolean }) => (slow ? <Notice>{messages.account.slow}</Notice> : null);

const styles = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center', width: '100%', maxWidth: 480, alignSelf: 'center', padding: 24, backgroundColor: theme.background },
  full: { flex: 1, backgroundColor: theme.background },
  footer: { padding: 24 },
  title: { fontSize: 24, fontWeight: '700', color: theme.text },
  text: { marginTop: 16, fontSize: 16, lineHeight: 24, color: theme.text },
  label: { marginTop: 16, marginBottom: 4, fontSize: 14, color: theme.text },
  input: {
    minHeight: TOUCH_TARGET, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.border, borderRadius: 4,
    fontSize: 16, color: theme.text,
  },
  inputError: { borderColor: theme.danger, borderWidth: 2 },
  help: { marginTop: 4, fontSize: 14, color: theme.textMuted },
  error: { marginTop: 8, fontSize: 14, color: theme.danger },
  button: {
    marginTop: 16, minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, paddingHorizontal: 16, borderRadius: 4,
    alignItems: 'center', justifyContent: 'center',
  },
  primary: { backgroundColor: theme.accent },
  primaryText: { fontSize: 16, fontWeight: '600', color: theme.accentFg },
  linkText: { fontSize: 16, fontWeight: '600', color: theme.text, textDecorationLine: 'underline' },
  check: { marginTop: 8, minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, flexDirection: 'row', alignItems: 'center', gap: 12 },
  box: {
    width: 24, height: 24, borderWidth: 2, borderColor: theme.border, borderRadius: 4,
    alignItems: 'center', justifyContent: 'center',
  },
  boxOn: { backgroundColor: theme.accent },
  mark: { fontSize: 16, lineHeight: 20, fontWeight: '700', color: theme.accentFg },
  checkText: { fontSize: 16, color: theme.text },
});

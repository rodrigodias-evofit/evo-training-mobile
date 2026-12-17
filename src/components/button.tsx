import { Pressable, StyleSheet, Text } from 'react-native';
import { theme, TOUCH_TARGET } from '@/core/theme';

interface ButtonProps {
  label: string;
  /** Rótulo lido pelo leitor de tela, quando o texto visível não basta. */
  accessibilityLabel?: string;
  /** Texto visível enquanto a ação corre. O rótulo lido continua o mesmo. */
  busyLabel?: string;
  variant?: 'primary' | 'secondary' | 'link';
  disabled?: boolean;
  busy?: boolean;
  onPress: () => void;
}

export function Button({
  label, accessibilityLabel = label, busyLabel = label, variant = 'primary', disabled = false, busy = false, onPress,
}: ButtonProps) {
  const off = disabled || busy;
  return (
    <Pressable
      role="button"
      accessibilityLabel={accessibilityLabel}
      aria-busy={busy}
      aria-disabled={off}
      disabled={off}
      onPress={onPress}
      style={[styles.button, boxes[variant], off && styles.off]}
    >
      <Text style={[styles.text, texts[variant]]}>{busy ? busyLabel : label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, paddingHorizontal: 16, borderRadius: 4, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center',
  },
  off: { opacity: 0.5 },
  text: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
});
const boxes = StyleSheet.create({
  primary: { backgroundColor: theme.accent, borderColor: theme.accent },
  secondary: { backgroundColor: theme.background, borderColor: theme.accent },
  link: { borderColor: 'transparent' },
});
const texts = StyleSheet.create({
  primary: { color: theme.accentFg },
  secondary: { color: theme.text },
  link: { color: theme.text, textDecorationLine: 'underline' },
});

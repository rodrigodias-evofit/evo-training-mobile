import { Pressable, StyleSheet, Text } from 'react-native';
import { theme, TOUCH_TARGET } from '@/core/theme';

interface ActionButtonProps {
  label: string;
  /** Rótulo lido pelo leitor de tela, quando o texto visível não basta. */
  accessibilityLabel?: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  busy?: boolean;
}

export function ActionButton({ label, accessibilityLabel = label, onPress, secondary, disabled = false, busy = false }: ActionButtonProps) {
  const off = disabled || busy;
  return (
    <Pressable
      role="button"
      accessibilityLabel={accessibilityLabel}
      aria-busy={busy}
      aria-disabled={off}
      disabled={off}
      onPress={onPress}
      style={[styles.button, secondary ? styles.secondary : styles.primary, off && styles.off]}
    >
      <Text style={[styles.text, secondary && styles.secondaryText]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, paddingHorizontal: 16, borderRadius: 4, borderWidth: 1, borderColor: theme.accent,
    alignItems: 'center', justifyContent: 'center',
  },
  primary: { backgroundColor: theme.accent },
  secondary: { backgroundColor: theme.background },
  off: { opacity: 0.5 },
  text: { fontSize: 16, fontWeight: '600', color: theme.accentFg },
  secondaryText: { color: theme.text },
});

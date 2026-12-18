import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text } from 'react-native';
import { theme, TOUCH_TARGET, type } from '@/core/theme';

interface ButtonProps {
  label: string;
  /** Rótulo lido pelo leitor de tela, quando o texto visível não basta. */
  accessibilityLabel?: string;
  /** Texto visível enquanto a ação corre. O rótulo lido continua o mesmo. */
  busyLabel?: string;
  href?: string;
  variant?: 'primary' | 'secondary' | 'link';
  disabled?: boolean;
  busy?: boolean;
  onPress: () => void;
}

export function Button({
  label, href, accessibilityLabel = label, busyLabel = label, variant = 'primary', disabled = false, busy = false, onPress,
}: ButtonProps) {
  const [hover, setHover] = useState(false);
  const off = disabled || busy;
  return (
    <Pressable
      {...(href && !off && Platform.OS === 'web' ? { href, hrefAttrs: { target: '_blank', rel: 'noopener' } } : {})}
      role={href ? 'link' : 'button'}
      accessibilityLabel={accessibilityLabel}
      aria-busy={busy}
      aria-disabled={off}
      disabled={off}
      onPress={(event) => {
        if (href && Platform.OS === 'web') event.preventDefault();
        onPress();
      }}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      style={({ pressed }) => [styles.button, boxes[variant], (pressed || hover) && active[variant], off && variant !== 'link' && styles.off]}
    >
      {({ pressed }) => (
        <Text style={[styles.text, texts[variant], variant === 'link' && (hover || pressed) && styles.activeLink, off && styles.offText]}>
          {busy ? busyLabel : label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, maxWidth: '100%', borderRadius: theme.radius.sm,
    alignItems: 'center', justifyContent: 'center',
  },
  off: { backgroundColor: theme.line, borderColor: theme.line },
  offText: { color: theme.text, opacity: 0.68 },
  text: { fontSize: 14, fontFamily: theme.font.semi, textAlign: 'center' },
  activeLink: { color: theme.blueDark },
});
const boxes = StyleSheet.create({
  primary: { minHeight: 48, backgroundColor: theme.accent, paddingVertical: 14, paddingHorizontal: 16 },
  secondary: {
    backgroundColor: theme.surface, borderWidth: theme.borderWidth, borderColor: theme.text, paddingVertical: 10, paddingHorizontal: 14,
  },
  link: { paddingHorizontal: 2 },
});
const active = StyleSheet.create({
  primary: { backgroundColor: theme.accentDark },
  secondary: { backgroundColor: theme.background },
  link: {},
});
const texts = StyleSheet.create({
  primary: type.primary,
  secondary: { color: theme.text },
  link: { color: theme.blue, fontSize: 12 },
});

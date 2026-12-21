import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, TOUCH_TARGET, type } from '@/core/theme';
import { CheckMark } from './ginga';
import { Alert } from './page';

interface FieldProps extends Omit<TextInputProps, 'style' | 'accessibilityLabel' | 'accessibilityHint'> {
  label: string;
  help?: string;
  error?: string | null;
}

/**
 * Campo com rótulo, ajuda e erro. Campo de senha (`secureTextEntry`) ganha o botão "Mostrar" ao lado:
 * quem digita confere o que escreveu antes de enviar. A senha volta a ficar oculta quando a tela é aberta de novo.
 */
export function Field({ label, help, error = null, secureTextEntry, ...input }: FieldProps) {
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  const field = (
    <TextInput
      autoCapitalize="none"
      autoCorrect={false}
      {...input}
      placeholderTextColor={theme.textMuted}
      onFocus={(event) => { setFocused(true); input.onFocus?.(event); }}
      onBlur={(event) => { setFocused(false); input.onBlur?.(event); }}
      secureTextEntry={secureTextEntry ? !shown : undefined}
      accessibilityLabel={label}
      accessibilityHint={error ?? help}
      style={[styles.input, focused && styles.focused, secureTextEntry && styles.grow, input.multiline && styles.multiline, error ? styles.inputError : null]}
    />
  );
  const word = shown ? messages.field.hide : messages.field.show;
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {secureTextEntry ? (
        <View style={styles.row}>
          {field}
          <Pressable role="button" accessibilityLabel={`${word}: ${label}`} onPress={() => setShown((on) => !on)} style={styles.reveal}>
            <Text style={styles.revealText}>{word}</Text>
          </Pressable>
        </View>
      ) : field}
      {help ? <Text style={styles.help}>{help}</Text> : null}
      <Alert>{error}</Alert>
    </View>
  );
}

/** Campo que o aparelho não guarda para sugerir depois: código de convite, código de redefinição e nota de lesão. */
export const PrivateField = (props: Omit<FieldProps, 'autoComplete'>) => (
  <Field {...props} autoComplete="off" importantForAutofill="no" textContentType="none" spellCheck={false} />
);

interface CheckboxProps {
  disabled?: boolean;
  label: string;
  text: string;
  checked: boolean;
  onToggle: () => void;
}

export function Checkbox({ label, text, checked, onToggle, disabled = false }: CheckboxProps) {
  return (
    <Pressable role="checkbox" aria-checked={checked} disabled={disabled} aria-disabled={disabled} accessibilityLabel={label} onPress={onToggle} style={styles.option}>
      <CheckMark checked={checked} />
      <Text style={styles.optionText}>{text}</Text>
    </Pressable>
  );
}

/** Chave de ligar e desligar. A posição e a palavra dizem o estado, e não só a cor. */
export function Toggle({ label, on, busy = false, states, onToggle }: {
  label: string; on: boolean; busy?: boolean; states: { on: string; off: string }; onToggle: () => void;
}) {
  return (
    <Pressable role="switch" aria-checked={on} aria-busy={busy} aria-disabled={busy} disabled={busy} accessibilityLabel={label} onPress={onToggle} style={styles.option}>
      <Text style={styles.optionText}>{label}</Text>
      <Text style={styles.help}>{on ? states.on : states.off}</Text>
      <View style={[styles.track, on && styles.trackOn]}><View style={[styles.thumb, on && styles.thumbOn]} /></View>
    </Pressable>
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  error?: string | null;
  onChange: (value: T) => void;
}

/** Uma escolha entre várias. */
export function Choice<T extends string>({ label, options, value, error, onChange }: ChoiceProps<T>) {
  return (
    <View role="radiogroup" accessibilityLabel={label} style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.options}>
        {options.map((option) => {
          const on = option.value === value;
          return (
            <Pressable key={option.value} role="radio" aria-checked={on} accessibilityLabel={option.label} onPress={() => onChange(option.value)} style={[styles.pill, on && styles.pillOn]}>
              <Text style={[styles.choice, on && styles.selected]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Alert>{error}</Alert>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 4 },
  label: type.label,
  input: {
    minHeight: 48, paddingHorizontal: 12, borderWidth: theme.borderWidth, borderColor: theme.line, borderRadius: theme.radius.sm,
    backgroundColor: theme.surface, fontFamily: theme.font.body, fontSize: 15, color: theme.text,
  },
  focused: { borderColor: theme.accent, outlineColor: theme.accent, outlineWidth: 2, outlineOffset: 2 },
  multiline: { minHeight: 96, paddingVertical: 12, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: 8 },
  grow: { flex: 1, minWidth: 0 },
  reveal: {
    minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, paddingHorizontal: 12, borderWidth: theme.borderWidth, borderColor: theme.text, borderRadius: theme.radius.sm, backgroundColor: theme.surface,
    alignItems: 'center', justifyContent: 'center',
  },
  revealText: type.name,
  inputError: { borderColor: theme.danger, borderWidth: 2 },
  help: type.detail,
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 12 },
  optionText: { ...type.body, flexShrink: 1 },
  pill: {
    minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, maxWidth: '100%', justifyContent: 'center', alignItems: 'center',
    borderRadius: theme.radius.pill, borderColor: theme.line, borderWidth: theme.borderWidth, backgroundColor: theme.surface, paddingHorizontal: 14,
  },
  pillOn: { backgroundColor: theme.text, borderColor: theme.text },
  choice: { fontFamily: theme.font.medium, fontSize: 14, color: theme.textMuted },
  selected: { fontFamily: theme.font.bold, color: theme.surface },
  track: { width: 48, height: 28, padding: 2, borderWidth: 2, borderColor: theme.border, borderRadius: 14, justifyContent: 'center' },
  trackOn: { backgroundColor: theme.accent },
  thumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: theme.border },
  thumbOn: { alignSelf: 'flex-end', backgroundColor: theme.accentFg },
});

import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, TOUCH_TARGET } from '@/core/theme';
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
  const [shown, setShown] = useState(false);
  const field = (
    <TextInput
      autoCapitalize="none"
      autoCorrect={false}
      {...input}
      secureTextEntry={secureTextEntry ? !shown : undefined}
      accessibilityLabel={label}
      accessibilityHint={error ?? help}
      style={[styles.input, secureTextEntry && styles.grow, input.multiline && styles.multiline, error ? styles.inputError : null]}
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
  label: string;
  text: string;
  checked: boolean;
  onToggle: () => void;
}

export function Checkbox({ label, text, checked, onToggle }: CheckboxProps) {
  return (
    <Pressable role="checkbox" aria-checked={checked} accessibilityLabel={label} onPress={onToggle} style={styles.option}>
      <View style={[styles.box, checked && styles.boxOn]}>{checked ? <Text style={styles.mark}>✓</Text> : null}</View>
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
            <Pressable key={option.value} role="radio" aria-checked={on} accessibilityLabel={option.label} onPress={() => onChange(option.value)} style={styles.option}>
              <View style={[styles.box, styles.round]}>{on ? <View style={styles.dot} /> : null}</View>
              <Text style={styles.optionText}>{option.label}</Text>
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
  label: { fontSize: 14, color: theme.text },
  input: {
    minHeight: TOUCH_TARGET, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.border, borderRadius: 4,
    fontSize: 16, color: theme.text,
  },
  multiline: { minHeight: 96, paddingVertical: 12, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: 8 },
  grow: { flex: 1, minWidth: 0 },
  reveal: {
    minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.border, borderRadius: 4,
    alignItems: 'center', justifyContent: 'center',
  },
  revealText: { fontSize: 16, color: theme.text },
  inputError: { borderColor: theme.danger, borderWidth: 2 },
  help: { fontSize: 14, color: theme.textMuted },
  options: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 },
  option: { minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 12 },
  optionText: { flexShrink: 1, fontSize: 16, color: theme.text },
  box: {
    width: 24, height: 24, borderWidth: 2, borderColor: theme.border, borderRadius: 4,
    alignItems: 'center', justifyContent: 'center',
  },
  boxOn: { backgroundColor: theme.accent },
  mark: { fontSize: 16, lineHeight: 20, fontWeight: '700', color: theme.accentFg },
  round: { borderRadius: 12 },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: theme.accent },
  track: { width: 48, height: 28, padding: 2, borderWidth: 2, borderColor: theme.border, borderRadius: 14, justifyContent: 'center' },
  trackOn: { backgroundColor: theme.accent },
  thumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: theme.border },
  thumbOn: { alignSelf: 'flex-end', backgroundColor: theme.accentFg },
});

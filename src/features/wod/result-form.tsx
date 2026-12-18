import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/button';
import { Choice, Field } from '@/components/fields';
import { Alert } from '@/components/page';
import { messages } from '@/core/i18n/messages.pt-BR';
import { FIELDS_OF, inputOf, readResult, type ResultErrors, type ResultInput, type ResultKind, type ResultValue, type Scale } from './result-parse';

const t = messages.wod;

interface ResultFormProps {
  allowed: readonly ResultKind[];
  initial: ResultValue | null;
  onSave: (value: ResultValue) => Promise<void>;
  onCancel?: () => void;
}

const SCALES: readonly { value: Scale; label: string }[] = [
  { value: 'rx', label: t.scales.rx },
  { value: 'scaled', label: t.scales.scaled },
];

/** Formulário do resultado. Mostra só os tipos que o formato aceita e só os campos do tipo escolhido. */
export function ResultForm({ allowed, initial, onSave, onCancel }: ResultFormProps) {
  const [input, setInput] = useState<ResultInput>(() => inputOf(initial, allowed));
  const [errors, setErrors] = useState<ResultErrors>({});
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  if (allowed.length === 0) return <Alert>{t.noResultKinds}</Alert>;

  const change = <K extends keyof ResultInput>(key: K, value: ResultInput[K], field: keyof ResultErrors) => {
    setInput((current) => ({ ...current, [key]: value }));
    // O erro do campo some quando a pessoa corrige; os outros continuam.
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  async function save() {
    const read = readResult(input, allowed);
    if (!read.ok) {
      setErrors(read.errors);
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      await onSave(read.value);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const fields = input.resultKind ? FIELDS_OF[input.resultKind] : [];
  return (
    <View style={styles.form}>
      <Choice label={t.scale} options={SCALES} value={input.scale} error={errors.scale} onChange={(value) => change('scale', value, 'scale')} />
      {allowed.length > 1 ? (
        <Choice
          label={t.kind} value={input.resultKind} error={errors.kind}
          options={allowed.map((kind) => ({ value: kind, label: t.kinds[kind] }))}
          onChange={(value) => change('resultKind', value, 'kind')}
        />
      ) : null}
      {allowed.length === 1 ? <Alert>{errors.kind}</Alert> : null}
      {fields.includes('time') ? (
        <Field label={t.time} help={t.timeHelp} value={input.time} error={errors.time} keyboardType="numbers-and-punctuation" inputMode="text"
          onChangeText={(value) => change('time', value, 'time')} />
      ) : null}
      {fields.includes('rounds') ? (
        <Field label={t.rounds} value={input.rounds} error={errors.rounds} keyboardType="number-pad" inputMode="numeric"
          onChangeText={(value) => change('rounds', value, 'rounds')} />
      ) : null}
      {fields.includes('extraReps') ? (
        <Field label={t.extraReps} value={input.extraReps} error={errors.extraReps} keyboardType="number-pad" inputMode="numeric"
          onChangeText={(value) => change('extraReps', value, 'extraReps')} />
      ) : null}
      {fields.includes('loadKg') ? (
        <Field label={t.loadKg} value={input.loadKg} error={errors.loadKg} keyboardType="decimal-pad" inputMode="decimal"
          onChangeText={(value) => change('loadKg', value, 'loadKg')} />
      ) : null}
      <Alert>{failed ? messages.state.error : null}</Alert>
      <Button label={t.save} busy={busy} onPress={() => void save()} />
      {onCancel ? <Button variant="secondary" label={t.cancelEdit} onPress={onCancel} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({ form: { gap: 12 } });

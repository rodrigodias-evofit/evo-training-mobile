import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/button';
import { Checkbox, Field } from '@/components/fields';
import { Alert, Notice } from '@/components/page';
import { formatNumber } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import type { SetData } from '@/core/sync/types';
import type { AthleteItem } from '../week-view/api';
import { TimedHeading, useSetClock } from './WorkoutClock';
import { optional, parseKg, parseReps, parseRpe } from '../validation';

const t = messages.training;
const text = (n: number | null) => (n === null ? '' : formatNumber(n));

interface SetRowProps {
  item: AthleteItem;
  setNo: number;
  /** A série já salva no aparelho, quando existe. */
  saved: Omit<SetData, 'performedAt'> | null;
  /** Última carga do exercício (sugestão). */
  suggestionKg: number | null;
  onSave: (values: { loadKg: number | null; reps: number | null; rpe: number | null; done: boolean }) => Promise<void>;
}

/** Uma série: carga, repetições, RPE e "feita". "Salvar série" grava no aparelho, com ou sem internet. */
export function SetRow({ item, setNo, saved, suggestionKg, onSave }: SetRowProps) {
  const { exerciseName } = item;
  const clock = useSetClock(item, setNo);
  const [kg, setKg] = useState(text(saved?.loadKg ?? null));
  const [reps, setReps] = useState(text(saved?.reps ?? null));
  const [rpe, setRpe] = useState(text(saved?.rpe ?? null));
  const [done, setDone] = useState(saved?.done ?? true);
  const [errors, setErrors] = useState<{ kg?: string; reps?: string; rpe?: string }>({});
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>(saved ? 'saved' : 'idle');

  async function save() {
    const load = optional(kg, parseKg);
    const count = optional(reps, parseReps);
    const effort = optional(rpe, parseRpe);
    const next = { kg: load.ok ? undefined : t.fields.kg, reps: count.ok ? undefined : t.fields.reps, rpe: effort.ok ? undefined : t.fields.rpe };
    setErrors(next);
    if (!load.ok || !count.ok || !effort.ok) return;
    setStatus('saving');
    try {
      await onSave({ loadKg: load.value, reps: count.value, rpe: effort.value, done });
      if (done) clock.afterSave();
      setStatus('saved');
    } catch {
      setStatus('failed');
    }
  }

  return (
    <View style={styles.row} accessibilityLabel={`${t.set(setNo)}: ${exerciseName}`}>
      <TimedHeading item={item} setNo={setNo} />
      <View style={styles.fields}>
        <View style={styles.field}>
          <Field label={t.load} value={kg} onChangeText={setKg} keyboardType="decimal-pad" inputMode="decimal" error={errors.kg}
            placeholder={suggestionKg === null ? undefined : formatNumber(suggestionKg)} />
        </View>
        <View style={styles.field}>
          <Field label={t.reps} value={reps} onChangeText={setReps} keyboardType="number-pad" inputMode="numeric" error={errors.reps} />
        </View>
        <View style={styles.field}>
          <Field label={t.rpe} value={rpe} onChangeText={setRpe} keyboardType="decimal-pad" inputMode="decimal" error={errors.rpe} />
        </View>
      </View>
      <Checkbox label={`${t.done}: ${t.set(setNo)}`} text={t.doneText} checked={done} onToggle={() => setDone((now) => !now)} />
      <Button label={t.save} accessibilityLabel={t.saveLabel(exerciseName, setNo)} busy={status === 'saving'} onPress={() => void save()} />
      {status === 'saved' ? <Notice>{t.saved}</Notice> : null}
      <Alert>{status === 'failed' ? messages.state.error : null}</Alert>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { gap: 8, paddingVertical: 8, borderTopWidth: 1, borderColor: theme.line },
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  field: { flexGrow: 1, flexBasis: 80 },
});

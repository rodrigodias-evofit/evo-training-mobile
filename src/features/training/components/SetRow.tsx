import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Field } from '@/components/fields';
import { Alert } from '@/components/page';
import { formatKg, formatNumber } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, type } from '@/core/theme';
import type { SetData } from '@/core/sync/types';
import type { AthleteItem } from '../week-view/api';
import { deadline, setKey, type SetDraft } from '../clock';
import { IntervalSetting, restOf, useClock } from './WorkoutClock';
import { Exercise } from './exercise';
import { optional, parseKg, parseReps, parseRpe } from '../validation';

const t = messages.training;
const text = (n: number | null) => (n === null ? '' : formatNumber(n));

interface SetRowProps {
  item: AthleteItem;
  video: ReactNode;
  onPain: () => void;
  setNo: number;
  /** A série já salva no aparelho, quando existe. */
  saved: Omit<SetData, 'performedAt'> | null;
  /** Última carga do exercício (sugestão). */
  suggestionKg: number | null;
  onSave: (values: { loadKg: number | null; reps: number | null; rpe: number | null; done: boolean }) => Promise<void>;
}

// O vencimento acompanha o relógio do aparelho, inclusive ao retornar de uma suspensão.
function useRestEnd(end: number | null, onEnd: () => void) {
  const finish = useEffectEvent(onEnd);
  useEffect(() => {
    if (end === null) return;
    let fired = false;
    const check = () => {
      if (fired || Date.now() < end) return;
      fired = true;
      clearInterval(timer);
      finish();
    };
    const timer = setInterval(check, 250);
    const sub = AppState.addEventListener('change', check);
    check();
    return () => { clearInterval(timer); sub.remove(); };
  }, [end]);
}

const c = t.clock;
export function SetRow({ item, setNo, saved, suggestionKg, onSave, video, onPain }: SetRowProps) {
  const { exerciseName } = item;
  const { clock, send } = useClock();
  const target = { itemId: item.id, setNo };
  const key = setKey(target);
  const editing = saved?.done === true;
  const countSets = item.sets ?? 1;
  const rest = clock.active?.phase === 'rest' ? clock.active : null;
  const fields = clock.drafts?.[key] ?? {
    kg: text(saved?.loadKg ?? null), reps: text(saved?.reps ?? null), rpe: text(saved?.rpe ?? null),
  };
  const { kg, reps, rpe } = fields;
  const [errors, setErrors] = useState<{ kg?: string; reps?: string; rpe?: string }>({});
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed'>('idle');
  const saving = useRef(false);
  const busy = status === 'saving';
  const change = (field: keyof SetDraft) => (value: string) => send({ kind: 'draft', target, fields: { ...fields, [field]: value } });
  const startRest = () => send({ kind: 'rest', target, seconds: restOf(clock, item) });

  async function save() {
    if (saving.current) return;
    const load = optional(kg, parseKg);
    const count = optional(reps, parseReps);
    const effort = optional(rpe, parseRpe);
    setErrors({ kg: load.ok ? undefined : t.fields.kg, reps: count.ok ? undefined : t.fields.reps, rpe: effort.ok ? undefined : t.fields.rpe });
    if (!load.ok || !count.ok || !effort.ok) return;
    saving.current = true;
    setStatus('saving');
    try {
      await onSave({ loadKg: load.value, reps: count.value, rpe: effort.value, done: true });
      send({ kind: 'complete', target, editing });
    } catch {
      saving.current = false;
      setStatus('failed');
    }
  }
  useRestEnd(deadline(rest), () => void save());

  return (
    <>
      <Exercise item={item} video={video} />
      {suggestionKg === null ? null : <Text style={type.detail}>{t.lastLoad(formatKg(suggestionKg))}</Text>}
      {!editing && <IntervalSetting item={item} />}
      <View style={styles.row} accessibilityLabel={`${t.set(setNo)}: ${exerciseName}`}>
        <View style={styles.phaseRow} accessibilityLiveRegion="polite">
          <Text role="heading" style={type.name}>{c.series(setNo, countSets)}</Text>
          {!editing && (
            <Text style={[styles.phase, rest && styles.restPhase]}>
              {rest ? rest.startedAt === null ? c.restPaused : c.restPhase(setNo) : c.workPhase}
            </Text>
          )}
        </View>
        {!editing && countSets > 1 && (
          <View aria-hidden style={styles.steps}>
            {Array.from({ length: countSets }, (_, i) => (
              <View key={i} style={[styles.step, i < setNo && styles.reached, rest && i === setNo - 1 && styles.restStep]} />
            ))}
          </View>
        )}
        {!editing && !clock.active && item.durationSec != null && (
          <Button variant="secondary" label={c.start} accessibilityLabel={c.startLabel(exerciseName, setNo)}
            onPress={() => send({ kind: 'start', target, duration: item.durationSec })} />
        )}
        {!editing && !rest && (
          <Button label={c.restNow(setNo)} onPress={startRest} disabled={busy} />
        )}
        {rest && <Text style={type.detail}>{c.duringRest}</Text>}
        <View style={styles.fields}>
          <View style={styles.field}>
            <Field label={t.load} value={kg} editable={!busy} onChangeText={change('kg')} keyboardType="decimal-pad" inputMode="decimal" error={errors.kg}
              placeholder={suggestionKg === null ? undefined : formatNumber(suggestionKg)} />
          </View>
          <View style={styles.field}>
            <Field label={t.reps} value={reps} editable={!busy} onChangeText={change('reps')} keyboardType="number-pad" inputMode="numeric" error={errors.reps} />
          </View>
          <View style={styles.field}>
            <Field label={t.rpe} value={rpe} editable={!busy} onChangeText={change('rpe')} keyboardType="decimal-pad" inputMode="decimal" error={errors.rpe} />
          </View>
        </View>
        <Alert>{status === 'failed' ? messages.state.error : errors.kg || errors.reps || errors.rpe ? c.retry : null}</Alert>
        <Button variant={editing || rest ? 'primary' : 'secondary'} label={editing ? c.correct : rest ? c.next : c.skip}
          accessibilityLabel={rest ? c.next : t.saveLabel(exerciseName, setNo)} busy={busy} onPress={() => void save()} />
      </View>
      <Button variant="link" label={t.pain} accessibilityLabel={t.painLabel(item.exerciseName)} onPress={onPain} />
    </>
  );
}

const styles = StyleSheet.create({
  row: { gap: 8, paddingVertical: 8, borderTopWidth: 1, borderColor: theme.line },
  phaseRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  phase: { ...type.chip, paddingHorizontal: 10, paddingVertical: 5, borderRadius: theme.radius.pill,
    overflow: 'hidden', backgroundColor: theme.tintGreen, color: theme.accentDark },
  restPhase: { backgroundColor: theme.yellow, color: theme.text },
  steps: { flexDirection: 'row', gap: 4, marginBottom: 4 },
  step: { flex: 1, height: 5, borderRadius: 4, backgroundColor: theme.line },
  reached: { backgroundColor: theme.accent },
  restStep: { backgroundColor: theme.yellow },
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  field: { flexGrow: 1, flexBasis: 80 },
});

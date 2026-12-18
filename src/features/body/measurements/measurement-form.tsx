import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Field } from '@/components/fields';
import { Notice, Page } from '@/components/page';
import { StateEmpty, StateForbidden, StateLoading } from '@/components/states';
import { maskDate } from '@/core/i18n/input';
import { messages } from '@/core/i18n/messages.pt-BR';
import { useSync } from '@/core/sync/sync-provider';
import { theme } from '@/core/theme';
import { MeasurementConsentGate } from './consent-gate';
import { formatDelta, useLocalMeasurements } from './evolution-screens';
import { formOf, parseMeasurementForm, typedValue, type MeasurementErrors, type MeasurementField, type MeasurementForm } from './measurement-parse';
import { createMeasurementRecorder } from './measurement-recorder';
import { dayOf, measurementsAllowed, timezoneOf, type LocalMeasurement } from './measurement-store';
import { diffAgainst, METRICS, seriesFor, type Metric } from './series';

const t = messages.measurements;

interface FormProps {
  measurement: LocalMeasurement | null;
  isAthlete: boolean;
  /** A medida foi guardada no aparelho. */
  onDone: () => void;
  onConsent: () => void;
  now?: () => number;
}

/** "-2,1 kg desde o primeiro registro e -0,6 kg desde o último", na hora em que o aluno digita. Sem registro anterior, nada. */
function TypedDiff({ metric, text, others }: { metric: Metric; text: string; others: readonly LocalMeasurement[] }) {
  const value = typedValue(metric, text);
  const diff = value === null ? null : diffAgainst(seriesFor(others, metric), value);
  if (!diff) return null;
  return (
    <Text testID={`measurement-diff-${metric}`} role="status" accessibilityLiveRegion="polite" style={styles.diff}>
      {t.typedDiff(formatDelta(diff.fromFirst, metric), formatDelta(diff.fromLast, metric))}
    </Text>
  );
}

/**
 * Nova medida e edição. Salvar grava no aparelho e na fila (funciona sem internet). Erro aparece no campo e não apaga os outros.
 * A data começa em hoje e não aceita o futuro. Peso é obrigatório; as circunferências são opcionais.
 */
export function MeasurementFormScreen({ measurement, isAthlete, onDone, onConsent, now = Date.now }: FormProps) {
  const sync = useSync();
  const today = dayOf(now(), timezoneOf(sync?.pack ?? null));
  const [form, setForm] = useState<MeasurementForm>(() => formOf(measurement, today));
  const [errors, setErrors] = useState<MeasurementErrors>({});
  const [saving, setSaving] = useState(false);
  const { state } = useLocalMeasurements(sync);
  const record = sync?.record;
  const pack = sync?.pack ?? null;
  const recorder = useMemo(() => (record ? createMeasurementRecorder({ engine: { record }, pack: () => pack }) : null), [record, pack]);
  // A diferença compara com o que está guardado. Na edição, a própria medida fica de fora.
  const others = useMemo(() => (state.status === 'ready' ? state.items.filter(({ id }) => id !== measurement?.id) : []), [state, measurement?.id]);

  if (!isAthlete) return <StateForbidden />;
  if (!sync || !recorder) return <StateLoading />;
  if (!measurementsAllowed(sync.pack)) return <MeasurementConsentGate state={sync.pack?.consents.health_diary ?? null} onActivate={onConsent} />;

  const set = (key: MeasurementField) => (value: string) => setForm((f) => ({ ...f, [key]: key === 'date' ? maskDate(value) : value }));
  const errorOf = (key: MeasurementField) => (errors[key] ? t.errors[errors[key]] : null);

  async function save() {
    const parsed = parseMeasurementForm(form, today);
    if (!parsed.ok) return void setErrors(parsed.errors);
    setErrors({});
    setSaving(true);
    try {
      const result = await recorder!.save(measurement?.id ?? null, parsed.data);
      if (result.stored) onDone();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Page title={measurement ? t.editTitle : t.newTitle}>
      {!sync.online ? <Notice>{t.offline}</Notice> : null}
      <Field label={t.fields.date} value={form.date} onChangeText={set('date')} keyboardType="number-pad" maxLength={10} error={errorOf('date')} />
      <Text style={styles.help}>{t.fields.help}</Text>
      {METRICS.map((metric) => (
        <View key={metric} style={styles.field}>
          <Field label={t.fields[metric]} value={form[metric]} onChangeText={set(metric)} keyboardType="decimal-pad" maxLength={7} error={errorOf(metric)} />
          <TypedDiff metric={metric} text={form[metric]} others={others} />
        </View>
      ))}
      <Button label={t.save} busy={saving} busyLabel={t.saving} onPress={() => void save()} />
    </Page>
  );
}

/** Edição de uma medida guardada no aparelho. Medida que não existe mais: aviso e volta. */
export function MeasurementEditScreen({ measurementId, onBack, ...rest }: Omit<FormProps, 'measurement'> & { measurementId: string; onBack: () => void }) {
  const sync = useSync();
  const { state } = useLocalMeasurements(sync);
  if (!rest.isAthlete) return <StateForbidden />;
  if (!sync) return <StateLoading />;
  if (!measurementsAllowed(sync.pack)) return <MeasurementConsentGate state={sync.pack?.consents.health_diary ?? null} onActivate={rest.onConsent} />;
  if (state.status === 'loading') return <StateLoading />;
  const found = state.status === 'ready' ? state.items.find(({ id }) => id === measurementId) ?? null : null;
  if (!found) return <StateEmpty title={t.notFound} action={{ label: t.back, onPress: onBack }} />;
  return <MeasurementFormScreen key={`${found.id}:${found.rev}`} measurement={found} {...rest} />;
}

const styles = StyleSheet.create({
  field: { gap: 4 },
  help: { fontFamily: theme.font.body, fontSize: 14, color: theme.textMuted },
  diff: { fontFamily: theme.font.body, fontSize: 14, color: theme.text },
});

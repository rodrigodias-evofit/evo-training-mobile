import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Field } from '@/components/fields';
import { Alert, Notice, Page } from '@/components/page';
import { StateEmpty, StateLoading } from '@/components/states';
import { messages } from '@/core/i18n/messages.pt-BR';
import { GlassCard } from '@/components/ginga';
import type { LocalStore } from '@/core/db/local-store';
import { type } from '@/core/theme';
import { clockKey, clockText, loadClock } from '../clock';
import { useNow } from './WorkoutClock';
import { updateAlert } from '../clock-alert';
import { useTraining } from '../hooks';
import { sessionHasSets, sessionRows, setsOf } from '../recorder';
import { NOTE_MAX, noteOk, optional, parseEffort } from '../validation';

const t = messages.training;

function WorkoutSummary({ store, id }: { store: LocalStore; id: string }) {
  const [summary, setSummary] = useState<{ start: number; sets: number; rest: number }>();
  const now = useNow();
  useEffect(() => {
    let alive = true;
    void Promise.all([sessionRows(store), setsOf(store, id), loadClock(store, id)]).then(([sessions, sets, clock]) => {
      const session = sessions.find((s) => s.id === id);
      if (!alive || !session) return;
      const done = sets.filter(({ data }) => data.done);
      setSummary({
        start: Date.parse(session.data.startedAt), sets: done.length,
        rest: done.reduce((sum, { data }) => sum + (clock.times[`${data.weekItemId}:${data.setNo}`]?.rest ?? 0), 0),
      });
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [store, id]);
  if (!summary) return null;
  return (
    <GlassCard>
      <Text style={type.name}>{t.clock.total} · {clockText(Math.max(0, Math.floor((now - summary.start) / 1000)))}</Text>
      <Text style={type.detail}>{t.clock.summary(summary.sets, clockText(summary.rest))}</Text>
    </GlassCard>
  );
}

/** Fim do treino: esforço e nota. Sem nenhuma série salva, pergunta antes de finalizar (RF-5.4, L-52). */
export function FinishForm({ sessionId, onDone }: { sessionId: string; onDone: () => void }) {
  const training = useTraining();
  const [effort, setEffort] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ effort?: string; note?: string }>({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [missing, setMissing] = useState(false);

  if (!training) return <StateLoading />;
  if (missing) return <StateEmpty title={t.noSession} />;
  const { recorder, sync } = training;

  async function finish(skipCheck: boolean) {
    const value = optional(effort, parseEffort);
    const next = { effort: value.ok ? undefined : t.fields.effort, note: noteOk(note) ? undefined : t.fields.note };
    setErrors(next);
    if (!value.ok || next.note) return;
    setBusy(true);
    setFailed(false);
    try {
      if (!(await sessionRows(sync.store)).some(({ id }) => id === sessionId)) return setMissing(true);
      if (!skipCheck && !(await sessionHasSets(sync.store, sessionId))) return setConfirming(true);
      await recorder.finishSession(sessionId, { effortRpe: value.value, note: note.trim() === '' ? null : note });
      await Promise.allSettled([
        updateAlert(sessionId, null, false),
        sync.store.transaction(() => sync.store.del(clockKey(sessionId))),
      ]);
      onDone();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title={t.finishTitle}>
      <WorkoutSummary id={sessionId} store={sync.store} />
      <Field label={t.effort} value={effort} onChangeText={setEffort} keyboardType="decimal-pad" inputMode="decimal" error={errors.effort} />
      <Field label={t.note} help={t.noteHelp} value={note} onChangeText={setNote} multiline maxLength={NOTE_MAX + 1} error={errors.note} />
      {confirming ? (
        <View style={styles.confirm}>
          <Notice>{t.noSets}</Notice>
          <Button variant="secondary" label={t.backToSets} onPress={() => setConfirming(false)} />
          <Button label={t.finishAnyway} busy={busy} onPress={() => void finish(true)} />
        </View>
      ) : (
        <Button label={t.finishButton} busy={busy} onPress={() => void finish(false)} />
      )}
      <Alert>{failed ? messages.state.error : null}</Alert>
    </Page>
  );
}

const styles = StyleSheet.create({ confirm: { gap: 12 } });

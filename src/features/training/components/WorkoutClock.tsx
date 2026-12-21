import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Pause, Play, RotateCcw, Timer } from 'lucide-react-native';
import { Button } from '@/components/button';
import { Field } from '@/components/fields';
import { Alert } from '@/components/page';
import type { LocalStore } from '@/core/db/local-store';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, type } from '@/core/theme';
import { clockKey, clockText, DEFAULT_REST, elapsed, transition, validInterval, type AlertStatus, type Clock, type Command, type Running } from '../clock';
import { allowExactAlarm, updateAlert } from '../clock-alert';
import type { AthleteItem } from '../week-view/api';

const t = messages.training.clock;
type Controls = { clock: Clock; send: (action: Command) => void };
const ClockContext = createContext<Controls | null>(null);

export function useClock() {
  const controls = useContext(ClockContext);
  if (!controls) throw new Error('WorkoutClock');
  return controls;
}

export const restOf = (clock: Clock, item: AthleteItem) => clock.intervals[item.id] ?? item.restSec ?? DEFAULT_REST;

export function WorkoutClock({ children, store, sessionId, initial, startedAt, title }: {
  children: ReactNode; store: LocalStore; sessionId: string; initial: Clock; startedAt: number; title: string;
}) {
  const [clock, setClock] = useState(initial);
  const latest = useRef(initial);
  const [failed, setFailed] = useState(false);
  const [alertStatus, setAlertStatus] = useState<AlertStatus>('ready');
  async function enableExact() {
    if (await allowExactAlarm()) setAlertStatus(await updateAlert(sessionId, latest.current.active, false));
  }

  useEffect(() => {
    if (initial.active && initial === latest.current) void updateAlert(sessionId, initial.active, false).then(setAlertStatus);
  }, [sessionId, initial]);

  function send(action: Command) {
    const previous = latest.current;
    const next = transition(previous, action, Date.now());
    if (next === previous) return;
    latest.current = next;
    setClock(next);
    if (next.active !== previous.active) {
      void updateAlert(sessionId, next.active, true).then(setAlertStatus, () => setAlertStatus('denied'));
    }
    // Só grava nas ações do aluno. A atualização do visor não gera escritas.
    void store.transaction(() => store.put(clockKey(sessionId), JSON.stringify(next))).then(
      () => setFailed(false), () => setFailed(true),
    );
  }

  return (
    <ClockContext.Provider value={{ clock, send }}>
      <ClockBar title={title} active={clock.active} startedAt={startedAt} alertStatus={alertStatus} enableExact={enableExact} />
      {children}
      {failed && <Alert>{t.unsaved}</Alert>}
    </ClockContext.Provider>
  );
}

export function IntervalSetting({ item }: { item: AthleteItem }) {
  const { clock, send } = useClock();
  const seconds = restOf(clock, item);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const selected = Number(draft);
  const valid = /^\d+$/.test(draft) && validInterval(selected);
  const adjusted = seconds !== (item.restSec ?? DEFAULT_REST);
  function apply(value: number) {
    send({ kind: 'adjust', itemId: item.id, seconds: value });
    setEditing(false);
  }
  return (
    <View style={styles.setting}>
      <View style={styles.line}>
        <Timer size={19} color={theme.text} aria-hidden />
        <View style={styles.grow}>
          <Text style={type.name}>{t.restTime(clockText(seconds))}</Text>
          <Text style={type.small}>{adjusted ? t.custom : item.restSec ? t.coach : t.defaultTime}</Text>
        </View>
        <Button variant="link" label={editing ? t.cancel : t.adjust} accessibilityLabel={editing ? t.cancel : t.adjustLabel(item.exerciseName)}
          onPress={() => { setDraft(String(seconds)); setEditing(!editing); }} />
      </View>
      {editing && (
        <View style={styles.editor}>
          <Field label={t.interval} value={draft} inputMode="numeric" keyboardType="number-pad" selectTextOnFocus
            onChangeText={setDraft} error={valid ? null : t.range} help={t.savedLocal} />
          <View style={styles.line}>
            {[30, 60, 90, 120].map((value) => (
              <Pressable key={value} role="button" aria-pressed={selected === value} onPress={() => setDraft(String(value))}
                style={[styles.option, selected === value && styles.selected]}>
                <Text style={[type.detail, selected === value && styles.bright]}>{clockText(value)}</Text>
              </Pressable>
            ))}
          </View>
          <Button label={t.apply} disabled={!valid} onPress={() => apply(selected)} />
          <Button variant="link" label={item.restSec ? t.useCoach(clockText(item.restSec)) : t.useDefault}
            onPress={() => apply(item.restSec ?? DEFAULT_REST)} />
        </View>
      )}
    </View>
  );
}

export function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const handle = setInterval(tick, 250);
    const subscription = AppState.addEventListener('change', tick);
    return () => { clearInterval(handle); subscription.remove(); };
  }, []);
  return now;
}

function ClockBar({ title, active, startedAt, alertStatus, enableExact }: {
  title: string; active: Running | null; startedAt: number; alertStatus: AlertStatus; enableExact: () => void;
}) {
  const { send } = useClock();
  const now = useNow();
  const total = Math.max(0, Math.floor((now - startedAt) / 1000));
  const paused = active?.startedAt === null;
  const ms = active ? elapsed(active, now) : 0;
  const limit = active?.limit;
  const seconds = limit == null ? Math.floor(ms / 1000) : Math.ceil(limit - ms / 1000);
  const expired = limit != null && seconds === 0;

  return (
    <View style={styles.bar}>
      <View style={styles.content}>
        <View style={styles.line}>
          <View style={styles.grow}>
            <Text style={styles.caption}>{t.total}</Text>
            <Text role="timer" accessibilityLabel={t.total} style={styles.digits}>{clockText(total)}</Text>
          </View>
          {!active && <Text numberOfLines={1} style={styles.title}>{title}</Text>}
          {active && (
            <>
              <View style={styles.grow}>
                <Text style={styles.caption}>{paused ? t.paused : active.phase === 'rest' ? t.restTitle : messages.training.set(active.setNo)}</Text>
                <Text role="timer" accessibilityLabel={active.phase === 'rest' ? t.restTitle : messages.training.set(active.setNo)}
                  style={[styles.digits, styles.yellow]}>{clockText(seconds)}</Text>
              </View>
              {!expired && <Pressable role="button" accessibilityLabel={paused ? t.resume : t.pause} style={styles.icon}
                onPress={() => send({ kind: paused ? 'resume' : 'pause' })}>
                {paused ? <Play size={20} color={theme.surface} aria-hidden /> : <Pause size={20} color={theme.surface} aria-hidden />}
              </Pressable>}
              <Pressable role="button" accessibilityLabel={t.reset} style={styles.icon} onPress={() => send({ kind: 'reset' })}>
                <RotateCcw size={19} color={theme.surface} aria-hidden />
              </Pressable>
            </>
          )}
        </View>
        {active && expired && <Text role="alert" style={styles.caption}>{t.finished[active.phase]}</Text>}
        {limit != null && <View style={styles.track}><View style={[styles.fill, { width: `${100 * ms / (limit * 1000)}%` }]} /></View>}
        {active && !expired && !paused && (
          alertStatus === 'approximate' ? (
            <Pressable role="button" onPress={enableExact} style={styles.permission}>
              <Text style={styles.caption}>{t.approximate}</Text><Text style={styles.permissionLink}>{t.allowExact}</Text>
            </Pressable>
          ) : alertStatus === 'denied' || (Platform.OS === 'web' && limit != null)
            ? <Text style={styles.caption}>{Platform.OS === 'web' ? t.web : t.denied}</Text> : null
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flexGrow: 1, minWidth: 0, flexShrink: 1 },
  line: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  setting: { backgroundColor: theme.background, borderRadius: theme.radius.sm, paddingHorizontal: 12, paddingVertical: 6 },
  editor: { gap: 8, paddingTop: 6 },
  option: { minHeight: 44, minWidth: 48, flexGrow: 1, justifyContent: 'center', alignItems: 'center', borderRadius: theme.radius.pill, borderWidth: 1, borderColor: theme.line },
  selected: { backgroundColor: theme.text },
  bright: { color: theme.surface, fontFamily: theme.font.bold },
  bar: { backgroundColor: theme.text },
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 18, paddingVertical: 8, gap: 6 },
  caption: { ...type.small, color: theme.mutedDark },
  permission: { minHeight: 44, justifyContent: 'center' },
  permissionLink: { ...type.small, color: theme.yellow, textDecorationLine: 'underline' },
  title: { ...type.chip, color: theme.text, backgroundColor: theme.yellow, paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: theme.radius.pill, maxWidth: '60%', overflow: 'hidden' },
  yellow: { color: theme.yellow },
  digits: { ...type.hero, fontSize: 26, fontVariant: ['tabular-nums'], flexGrow: 1, flexShrink: 0 },
  icon: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.sm, borderWidth: 1, borderColor: theme.mutedDark },
  track: { height: 5, backgroundColor: theme.track, borderRadius: 5, overflow: 'hidden' },
  fill: { height: 5, backgroundColor: theme.yellow },
});

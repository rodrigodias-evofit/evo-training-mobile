import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Pause, Play, RotateCcw, Timer } from 'lucide-react-native';
import { Button } from '@/components/button';
import { Field } from '@/components/fields';
import { Alert } from '@/components/page';
import type { LocalStore } from '@/core/db/local-store';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, type } from '@/core/theme';
import { clockKey, clockText, DEFAULT_REST, elapsed, setKey, transition, validInterval, type AlertStatus, type Clock, type Command, type Running } from '../clock';
import { allowExactAlarm, updateAlert } from '../clock-alert';
import type { AthleteItem } from '../week-view/api';

const t = messages.training.clock;
type Controls = { clock: Clock; send: (action: Command) => void };
const ClockContext = createContext<Controls | null>(null);

function useClock() {
  const controls = useContext(ClockContext);
  if (!controls) throw new Error('WorkoutClock');
  return controls;
}

const restOf = (clock: Clock, item: AthleteItem) => clock.intervals[item.id] ?? item.restSec ?? DEFAULT_REST;

export function WorkoutClock({ children, store, sessionId, initial, items }: {
  children: ReactNode; store: LocalStore; sessionId: string; initial: Clock; items: AthleteItem[];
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

  const item = items.find((i) => i.id === clock.active?.itemId);
  return (
    <ClockContext.Provider value={{ clock, send }}>
      {children}
      {failed && <Alert>{t.unsaved}</Alert>}
      {clock.active && item && <ClockBar active={clock.active} item={item} alertStatus={alertStatus} enableExact={enableExact} />}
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

export function useSetClock(item: AthleteItem, setNo: number) {
  const { clock, send } = useClock();
  const target = { itemId: item.id, setNo };
  const key = setKey(target);
  const active = clock.active && setKey(clock.active) === key ? clock.active : null;
  const rest = () => send({ kind: 'rest', target, seconds: restOf(clock, item) });
  return {
    active, times: clock.times[key], canStart: clock.active?.phase !== 'work',
    start: () => send({ kind: 'start', target, duration: item.durationSec ?? null }),
    rest, canRest: !clock.active,
    afterSave: () => {
      if (active?.phase === 'work') send({ kind: 'rest', target, seconds: restOf(clock, item), expected: active });
    },
  };
}

export function TimedHeading({ item, setNo }: { item: AthleteItem; setNo: number }) {
  const { active, times, start, canStart, rest, canRest } = useSetClock(item, setNo);
  const summary = [
    times?.work != null && t.workTime(clockText(times.work)),
    !active && times?.rest != null && t.restTime(clockText(times.rest)),
  ].filter(Boolean).join(' · ');
  return (
    <View>
      <View style={styles.line}>
        <Text role="heading" style={[type.name, styles.grow]}>{messages.training.set(setNo)}</Text>
        {active ? <Text style={styles.status}>{active.startedAt === null ? t.paused : active.phase === 'rest' ? t.restTitle : t.timing}</Text> : (
          <>
            {canRest && <Button label={t.rest} variant="link" accessibilityLabel={t.restLabel(item.exerciseName, setNo)} onPress={rest} />}
            {canStart && (
              <Pressable role="button" accessibilityLabel={t.startLabel(item.exerciseName, setNo)} onPress={start} style={styles.start}>
                <Timer size={16} color={theme.accentDark} aria-hidden /><Text style={styles.startText}>{t.start}</Text>
              </Pressable>
            )}
          </>
        )}
      </View>
      {summary && active?.phase !== 'work' ? <Text style={type.detail}>{summary}</Text> : null}
    </View>
  );
}

function ClockBar({ active, item, alertStatus, enableExact }: { active: Running; item: AthleteItem; alertStatus: AlertStatus; enableExact: () => void }) {
  const { clock, send } = useClock();
  const [now, setNow] = useState(Date.now);
  const work = active.phase === 'work';
  const paused = active.startedAt === null;
  const ms = elapsed(active, now);
  const left = active.limit === null ? null : active.limit * 1000 - ms;
  const expired = left === 0;
  const seconds = left === null ? Math.floor(ms / 1000) : Math.ceil(left / 1000);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    if (paused || expired) return;
    const handle = setInterval(tick, 250);
    const subscription = AppState.addEventListener('change', tick);
    return () => { clearInterval(handle); subscription.remove(); };
  }, [active, paused, expired]);

  return (
    <View style={styles.bar}>
      <View style={styles.content}>
        <View style={styles.line}>
          <Text style={styles.phase}>{work ? messages.training.set(active.setNo) : t.restTitle}</Text>
          <Text numberOfLines={1} style={[styles.caption, styles.grow]}>
            {!work ? `${messages.training.set(active.setNo)} · ` : ''}{item.exerciseName}
          </Text>
          {paused && !expired && <Text style={styles.caption}>{t.paused}</Text>}
        </View>
        {expired && <Text role="alert" accessibilityLiveRegion="assertive" style={styles.notice}>{t.finished[active.phase]}</Text>}
        <View style={[styles.line, styles.controls]}>
          <Text role="timer" style={[styles.digits, seconds >= 3600 && styles.longTime]}>{clockText(seconds)}</Text>
          {!expired && <Pressable role="button" accessibilityLabel={paused ? t.resume : t.pause} style={styles.icon}
            onPress={() => send({ kind: paused ? 'resume' : 'pause' })}>
            {paused ? <Play size={20} color={theme.surface} aria-hidden /> : <Pause size={20} color={theme.surface} aria-hidden />}
          </Pressable>}
          <Pressable role="button" accessibilityLabel={t.reset} style={styles.icon} onPress={() => send({ kind: 'reset' })}>
            <RotateCcw size={19} color={theme.surface} aria-hidden />
          </Pressable>
          <Button label={work ? t.rest : t.stop} onPress={() => work
            ? send({ kind: 'rest', target: { itemId: item.id, setNo: active.setNo }, seconds: restOf(clock, item) })
            : send({ kind: 'stop' })} />
        </View>
        {active.limit !== null && <View style={styles.track}><View style={[styles.fill, { width: `${100 * ms / (active.limit * 1000)}%` }]} /></View>}
        {!expired && !paused && (
          alertStatus === 'approximate' ? (
            <Pressable role="button" onPress={enableExact} style={styles.permission}>
              <Text style={styles.caption}>{t.approximate}</Text><Text style={styles.permissionLink}>{t.allowExact}</Text>
            </Pressable>
          ) : alertStatus === 'denied' || (Platform.OS === 'web' && left !== null)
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
  status: { ...type.chip, color: theme.accentDark, paddingVertical: 12 },
  start: { minHeight: 44, paddingHorizontal: 10, alignItems: 'center', flexDirection: 'row', gap: 5, backgroundColor: theme.tintGreen, borderRadius: theme.radius.sm },
  startText: { ...type.small, color: theme.accentDark, fontFamily: theme.font.bold },
  bar: { backgroundColor: theme.text },
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 12, gap: 9 },
  phase: { ...type.chip, color: theme.text, backgroundColor: theme.yellow, paddingHorizontal: 10, paddingVertical: 5, borderRadius: theme.radius.pill, overflow: 'hidden' },
  caption: { ...type.small, color: theme.mutedDark },
  permission: { minHeight: 44, justifyContent: 'center' },
  permissionLink: { ...type.small, color: theme.yellow, textDecorationLine: 'underline' },
  notice: { ...type.name, color: theme.surface },
  controls: { gap: 6 },
  digits: { ...type.hero, fontSize: 32, fontVariant: ['tabular-nums'], flexGrow: 1, flexShrink: 0 },
  longTime: { fontSize: 23 },
  icon: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.sm, borderWidth: 1, borderColor: theme.mutedDark },
  track: { height: 5, backgroundColor: theme.track, borderRadius: 5, overflow: 'hidden' },
  fill: { height: 5, backgroundColor: theme.yellow },
});

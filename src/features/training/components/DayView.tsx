import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Alert, Notice, Page, Paragraph, Section } from '@/components/page';
import { RequestState } from '@/components/request-state';
import { StateEmpty, StateLoading } from '@/components/states';
import type { PdfApi } from '@/core/api/pdf-api';
import { formatDay, formatKg, formatNumber } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import type { RecentSession, SetData } from '@/core/sync/types';
import { type } from '@/core/theme';
import { videoSearchUrl } from '@/core/video-search';
import { fileSaver } from '../file-saver';
import { useTraining } from '../hooks';
import { lastLoadFor, lastWorkout } from '../last-workout';
import { openSession, sessionRows, setsOf } from '../recorder';
import { downloadWeekPdf } from '../pdf-download';
import type { AthleteItem, CurrentWeek } from '../week-view/api';
import { isDeviceDay } from '../offline-week';
import { OutdatedNotice } from '../week-view/notices';
import { TodayScreen } from '../week-view/screens';
import { daysOf, hasWorkout, partsOf } from '../week-view/plan';
import { DayCard, GlassCard, SectionLabel } from '@/components/ginga';
import { useWeek } from '../week-view/week-provider';
import { PendingBadge } from './PendingBadge';
import { clockText, loadClock, setKey, type Clock } from '../clock';
import { WorkoutClock, useClock } from './WorkoutClock';
import { SetRow } from './SetRow';

const t = messages.training;

interface FrameProps {
  onConsent: () => void;
  children: (data: CurrentWeek, header: ReactNode) => ReactNode;
}

/** Os seis estados e os avisos da tela do treino do dia. */
function TrainingFrame({ onConsent, children }: FrameProps) {
  const { state, refresh } = useWeek();
  if (state.status !== 'ready') {
    return <RequestState state={state} offlineHelp={messages.week.offline} onRetry={() => void refresh()} onConsent={onConsent} />;
  }
  const { data, outdated } = state;
  const header = (
    <>
      {outdated === 'offline' ? <Notice>{t.offline}</Notice> : null}
      {outdated === 'offline' && isDeviceDay(data) ? <Notice>{t.deviceClock}</Notice> : null}
      {outdated && outdated !== 'offline' ? <OutdatedNotice outdated={outdated} today={data.today} data={data} /> : null}
    </>
  );
  return children(data, header);
}

/** O último treino registrado (L-52), para quem ainda não tem semana publicada. */
function LastWorkoutView({ session }: { session: RecentSession }) {
  return (
    <Section title={t.lastWorkoutTitle}>
      <Paragraph>{t.lastWorkoutOn(formatDay(session.startedAt.slice(0, 10)), session.dayIndex)}</Paragraph>
      <View role="list" style={styles.list}>
        {session.sets.map((set) => (
          <Text role="listitem" key={set.id} style={styles.text}>
            {[t.set(set.setNo), set.loadKg === null ? null : formatKg(set.loadKg), set.reps === null ? null : messages.week.reps(set.reps), set.rpe === null ? null : `RPE ${formatNumber(set.rpe)}`]
              .filter(Boolean).join(' · ')}
          </Text>
        ))}
      </View>
    </Section>
  );
}

/** "Baixar PDF da semana". Precisa de internet. */
export function PdfButton({ pdf, versionId }: { pdf: PdfApi; versionId: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  async function download() {
    setBusy(true);
    setMessage(null);
    const result = await downloadWeekPdf({ api: pdf, saver: fileSaver }, versionId).catch(() => ({ ok: false as const, message: messages.state.error }));
    setMessage(result.ok ? { ok: true, text: t.pdf.saved } : { ok: false, text: result.message });
    setBusy(false);
  }
  return (
    <View style={styles.stack}>
      <Button variant="secondary" label={t.pdf.download} busy={busy} onPress={() => void download()} />
      {message?.ok ? <Notice>{message.text}</Notice> : <Alert>{message?.text}</Alert>}
    </View>
  );
}

interface TodayProps {
  onConsent: () => void;
  onOpenPending: () => void;
  onStart: (dayIndex: number) => void;
  pdf: PdfApi;
}

/**
 * Aba "Hoje": a tela da HIST-ET-015, com o contador de pendências, "Iniciar treino", o PDF e, sem semana, o último treino (L-52).
 * A semana vem da API; sem internet, do pacote guardado (L-106).
 */
export function TodayTraining({ onConsent, onOpenPending, onStart, pdf }: TodayProps) {
  const training = useTraining();
  const last = lastWorkout(training?.sync.pack ?? null);
  return (
    <TodayScreen
      onConsent={onConsent}
      header={<PendingBadge onOpenPending={onOpenPending} />}
      todayActions={(day, data) => (data.current ? <StartButton versionId={data.current.versionId} dayIndex={day.dayIndex} onStart={onStart} /> : null)}
      footer={(data) => (data.current ? <PdfButton pdf={pdf} versionId={data.current.versionId} /> : null)}
      beforeNoWeek={last ? <LastWorkoutView session={last} /> : null}
    />
  );
}

function StartButton({ versionId, dayIndex, onStart }: { versionId: string; dayIndex: number; onStart: (dayIndex: number) => void }) {
  const training = useTraining();
  const [open, setOpen] = useState(false);
  const store = training?.sync.store;
  const summary = training?.sync.summary;
  useEffect(() => {
    if (!store) return;
    let alive = true;
    void openSession(store, versionId, dayIndex).then((found) => {
      if (alive) setOpen(found !== null);
    }, () => { if (alive) setOpen(false); });
    return () => { alive = false; };
  }, [store, versionId, dayIndex, summary]);
  return <Button label={open ? t.resume : t.start} onPress={() => onStart(dayIndex)} />;
}

interface TrainDayProps {
  dayIndex: number;
  onConsent: () => void;
  onOpenPending: () => void;
  onFinish: (sessionId: string) => void;
  onPain: (sessionId: string, exerciseId: string) => void;
}

/** O treino do dia: uma linha por série, com carga, repetições, RPE e "feita". Tudo grava no aparelho primeiro. */
export function TrainDay({ dayIndex, onConsent, onOpenPending, onFinish, onPain }: TrainDayProps) {
  return (
    <TrainingFrame onConsent={onConsent}>
      {(data, header) => {
        const day = data.current ? daysOf(data.current).find((one) => one.dayIndex === dayIndex) : undefined;
        const pending = <PendingBadge onOpenPending={onOpenPending} />;
        if (!data.current || !day || !hasWorkout(day)) return <Page>{header}{pending}<StateEmpty title={messages.week.noWorkout} /></Page>;
        return <DaySession pending={pending} header={header} key={`${data.current.versionId}:${dayIndex}`} versionId={data.current.versionId} day={day} onFinish={onFinish} onPain={onPain} />;
      }}
    </TrainingFrame>
  );
}

function DaySession({ header, pending, versionId, day, onFinish, onPain }: {
  header: ReactNode; pending: ReactNode;
  versionId: string; day: ReturnType<typeof daysOf>[number]; onFinish: (sessionId: string) => void; onPain: (sessionId: string, exerciseId: string) => void;
}) {
  const training = useTraining();
  const [startedAt, setStartedAt] = useState(0);
  const [initialClock, setInitialClock] = useState<Clock | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [saved, setSaved] = useState<Map<string, Omit<SetData, 'performedAt'>>>(new Map());
  const [failed, setFailed] = useState(false);
  const recorder = training?.recorder;
  const reload = training?.sync.reload;
  const store = training?.sync.store;

  useEffect(() => {
    if (!recorder || !store) return;
    let alive = true;
    void (async () => {
      const id = await recorder.startSession(day.dayIndex, versionId);
      const [sets, clock, sessions] = await Promise.all([setsOf(store, id), loadClock(store, id), sessionRows(store)]);
      const session = sessions.find((row) => row.id === id);
      if (!session) throw new Error('SESSION_NOT_FOUND');
      // O rascunho não dispara o envio. Atualize o botão "Continuar treino" na tela Hoje.
      if (session.rev === 0) void reload?.();
      const start = Date.parse(session.data.startedAt);
      if (!alive) return;
      setSaved(new Map(sets.map(({ data }) => [`${data.weekItemId}:${data.setNo}`, data])));
      setStartedAt(start);
      setInitialClock({ ...clock, since: clock.since ?? start });
      setSessionId(id);
    })().catch(() => setFailed(true));
    return () => {
      alive = false;
    };
  }, [recorder, store, day.dayIndex, versionId, reload]);

  const save = useCallback(async (item: AthleteItem, setNo: number, values: { loadKg: number | null; reps: number | null; rpe: number | null; done: boolean }) => {
    if (!recorder || !sessionId) return;
    const entry = { sessionId, weekItemId: item.id, exerciseId: item.exerciseId, setNo, ...values };
    await recorder.saveSet(entry);
    setSaved((prev) => new Map(prev).set(`${item.id}:${setNo}`, entry));
  }, [recorder, sessionId]);

  if (failed) return <Alert>{messages.state.error}</Alert>;
  if (!training || !sessionId || !store || !initialClock) return <StateLoading />;
  return (
    <WorkoutClock key={sessionId} initial={initialClock} sessionId={sessionId} store={store} startedAt={startedAt} title={day.title || messages.week.day(day.dayIndex)}>
      <GuidedDay day={day} header={header} pending={pending} saved={saved} offline={!training.sync.online}
        suggestion={(item) => lastLoadFor(training.sync.pack, item.exerciseId)?.loadKg ?? null}
        onSave={save} onFinish={() => onFinish(sessionId)} onPain={(item) => onPain(sessionId, item.exerciseId)} />
    </WorkoutClock>
  );
}

type Saved = Omit<SetData, 'performedAt'>;
const c = t.clock;

function GuidedDay({ day, header, pending, saved, offline, suggestion, onSave, onFinish, onPain }: {
  day: ReturnType<typeof daysOf>[number]; header: ReactNode; pending: ReactNode; saved: Map<string, Saved>; offline: boolean;
  suggestion: (item: AthleteItem) => number | null;
  onSave: (item: AthleteItem, n: number, values: Pick<Saved, 'loadKg' | 'reps' | 'rpe' | 'done'>) => Promise<void>;
  onFinish: () => void; onPain: (item: AthleteItem) => void;
}) {
  const { clock } = useClock();
  const [review, setReview] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const exercises = partsOf(day).flatMap(({ blocks }) => blocks.flatMap((block) =>
    [...block.items].sort((a, b) => a.position - b.position).map((item) => ({ item, block }))));
  const steps = exercises.flatMap(({ item, block }, index) =>
    Array.from({ length: item.sets ?? 1 }, (_, i) => ({
      key: setKey({ itemId: item.id, setNo: i + 1 }), item, block, index, setNo: i + 1,
    })));
  const done = steps.filter(({ key }) => saved.get(key)?.done);
  const selected = clock.active ? setKey(clock.active) : edit;
  const current = steps.find(({ key }) => key === selected) ?? steps.find(({ key }) => !saved.get(key)?.done);
  const rest = done.reduce((sum, { key }) => sum + (clock.times[key]?.rest ?? 0), 0);
  const item = current?.item;
  const video = item?.videoQuery;
  return (
    <Page key={current?.key ?? 'summary'}>
      {header}
      {current && item ? (
        <View style={styles.block}>
          <SectionLabel title={current.block.title || messages.week.kinds[current.block.kind]}
            detail={c.position(current.index + 1, exercises.length)} />
          <GlassCard>
            <SetRow item={item} setNo={current.setNo} suggestionKg={suggestion(item)} saved={saved.get(current.key) ?? null}
              video={video ? (
                <Button variant="link" href={videoSearchUrl(video)} disabled={offline} label={offline ? t.videoOffline : messages.week.video.toLowerCase()}
                  accessibilityLabel={offline ? messages.week.videoOfflineLabel(item.exerciseName) : messages.week.videoLabel(item.exerciseName)}
                  onPress={() => void Linking.openURL(videoSearchUrl(video)).catch(() => undefined)} />
              ) : null}
              onPain={() => onPain(item)}
              onSave={async (values) => {
                await onSave(item, current.setNo, values);
                setEdit(null);
                setReview(false);
              }} />
          </GlassCard>
        </View>
      ) : (
        <DayCard badge={day.title || messages.week.day(day.dayIndex)} title={steps.length ? c.complete : messages.week.noWorkout} />
      )}
      <View style={styles.stack}>
        <Text style={type.detail}>{c.summary(done.length, clockText(rest))}</Text>
        {!clock.active && <Button variant={current ? 'link' : 'primary'} label={t.finish} onPress={onFinish} />}
        {edit && <Button variant="link" label={c.closeReview} onPress={() => setEdit(null)} />}
        {!clock.active && done.length > 0 && !edit && (
          <Button variant="secondary" label={review ? c.closeReview : c.review} onPress={() => setReview(!review)} />
        )}
        {review && !clock.active && !edit && done.map(({ key, item: exercise, setNo }) => {
          const times = clock.times[key];
          const detail = [times?.work != null && clockText(times.work), times?.rest != null && c.restTime(clockText(times.rest))].filter(Boolean);
          return <Button key={key} variant="link" accessibilityLabel={c.edit(exercise.exerciseName, setNo)}
            label={[exercise.exerciseName, t.set(setNo), ...detail].join(' · ')} onPress={() => { setEdit(key); setReview(false); }} />;
        })}
      </View>
      {pending}
    </Page>
  );
}

const styles = StyleSheet.create({
  block: { gap: 12 },
  list: { gap: 4 },
  stack: { gap: 8 },
  text: type.body,
});

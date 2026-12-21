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
import { openSession, setsOf } from '../recorder';
import { downloadWeekPdf } from '../pdf-download';
import type { AthleteItem, CurrentWeek } from '../week-view/api';
import { isDeviceDay } from '../offline-week';
import { OutdatedNotice } from '../week-view/notices';
import { TodayScreen } from '../week-view/screens';
import { daysOf, hasWorkout, partsOf } from '../week-view/plan';
import { DayCard, GlassCard, SectionLabel } from '@/components/ginga';
import { Exercise } from './exercise';
import { completedItems } from './progress';
import { useWeek } from '../week-view/week-provider';
import { PendingBadge } from './PendingBadge';
import { loadClock, type Clock } from '../clock';
import { WorkoutClock, IntervalSetting } from './WorkoutClock';
import { SetRow } from './SetRow';

const t = messages.training;

interface FrameProps {
  onConsent: () => void;
  onOpenPending: () => void;
  children: (data: CurrentWeek, header: ReactNode) => ReactNode;
}

/** Os seis estados e os avisos da tela do treino do dia. */
function TrainingFrame({ onConsent, onOpenPending, children }: FrameProps) {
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
      <PendingBadge onOpenPending={onOpenPending} />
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
    <TrainingFrame onConsent={onConsent} onOpenPending={onOpenPending}>
      {(data, header) => {
        const day = data.current ? daysOf(data.current).find((one) => one.dayIndex === dayIndex) : undefined;
        if (!data.current || !day || !hasWorkout(day)) return <Page>{header}<StateEmpty title={messages.week.noWorkout} /></Page>;
        return <DaySession header={header} key={`${data.current.versionId}:${dayIndex}`} versionId={data.current.versionId} day={day} onFinish={onFinish} onPain={onPain} />;
      }}
    </TrainingFrame>
  );
}

function DaySession({ header, versionId, day, onFinish, onPain }: {
  header: ReactNode;
  versionId: string; day: ReturnType<typeof daysOf>[number]; onFinish: (sessionId: string) => void; onPain: (sessionId: string, exerciseId: string) => void;
}) {
  const training = useTraining();
  const [initialClock, setInitialClock] = useState<Clock | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [saved, setSaved] = useState<Map<string, Omit<SetData, 'performedAt'>>>(new Map());
  const [failed, setFailed] = useState(false);
  const recorder = training?.recorder;
  const store = training?.sync.store;

  useEffect(() => {
    if (!recorder || !store) return;
    let alive = true;
    void (async () => {
      const id = await recorder.startSession(day.dayIndex, versionId);
      const [sets, clock] = await Promise.all([setsOf(store, id), loadClock(store, id)]);
      if (!alive) return;
      setSaved(new Map(sets.map(({ data }) => [`${data.weekItemId}:${data.setNo}`, data])));
      setInitialClock(clock);
      setSessionId(id);
    })().catch(() => setFailed(true));
    return () => {
      alive = false;
    };
  }, [recorder, store, day.dayIndex, versionId]);

  const save = useCallback(async (item: AthleteItem, setNo: number, values: { loadKg: number | null; reps: number | null; rpe: number | null; done: boolean }) => {
    if (!recorder || !sessionId) return;
    const entry = { sessionId, weekItemId: item.id, exerciseId: item.exerciseId, setNo, ...values };
    await recorder.saveSet(entry);
    setSaved((prev) => new Map(prev).set(`${item.id}:${setNo}`, entry));
  }, [recorder, sessionId]);

  if (failed) return <Alert>{messages.state.error}</Alert>;
  if (!training || !sessionId || !store || !initialClock) return <StateLoading />;
  const offline = !training.sync.online;
  const items = day.blocks.flatMap((block) => block.items);
  const completed = completedItems(items, [...saved.values()]);

  return (
    <WorkoutClock key={sessionId} initial={initialClock} sessionId={sessionId} store={store} items={items}>
      <Page>
        {header}
        <View style={styles.day}>
          <DayCard badge={messages.week.day(day.dayIndex)} title={day.title || messages.week.dayTitle} />
          {partsOf(day).map(({ part, blocks }) => (
            <View key={part} style={styles.part}>
              {blocks.map((block) => (
                <View key={block.id} style={styles.block}>
                  <SectionLabel title={block.title ?? messages.week.kinds[block.kind]} detail={messages.week.exercises(block.items.length)} />
                  {[...block.items].sort((a, b) => a.position - b.position).map((item) => (
                    <ItemTrainer
                      key={item.id} item={item} offline={offline} saved={saved} done={completed.has(item.id)}
                      suggestionKg={lastLoadFor(training.sync.pack, item.exerciseId)?.loadKg ?? null}
                      onSave={(setNo, values) => save(item, setNo, values)}
                      onPain={() => onPain(sessionId, item.exerciseId)}
                    />
                  ))}
                </View>
              ))}
            </View>
          ))}
          <Button label={t.finish} onPress={() => onFinish(sessionId)} />
        </View>
      </Page>
    </WorkoutClock>
  );
}

function ItemTrainer({ item, offline, saved, done, suggestionKg, onSave, onPain }: {
  item: AthleteItem; offline: boolean; done: boolean; saved: Map<string, Omit<SetData, 'performedAt'>>; suggestionKg: number | null;
  onSave: (setNo: number, values: { loadKg: number | null; reps: number | null; rpe: number | null; done: boolean }) => Promise<void>;
  onPain: () => void;
}) {
  const sets = Array.from({ length: item.sets ?? 1 }, (_, i) => i + 1);
  return (
    <GlassCard>
      <Exercise item={item} done={done} video={item.videoQuery ? (
        <Button variant="link" href={videoSearchUrl(item.videoQuery)} disabled={offline} label={offline ? t.videoOffline : messages.week.video.toLowerCase()}
          accessibilityLabel={offline ? messages.week.videoOfflineLabel(item.exerciseName) : messages.week.videoLabel(item.exerciseName)}
          onPress={() => void Linking.openURL(videoSearchUrl(item.videoQuery ?? '')).catch(() => undefined)} />
      ) : null} />
      {suggestionKg === null ? null : <Text style={type.detail}>{t.lastLoad(formatKg(suggestionKg))}</Text>}
      <IntervalSetting item={item} />
      <View style={styles.actions}>
        <Button variant="secondary" label={t.pain} accessibilityLabel={t.painLabel(item.exerciseName)} onPress={onPain} />
      </View>
      {sets.map((setNo) => (
        <SetRow
          key={setNo} item={item} setNo={setNo} suggestionKg={suggestionKg}
          saved={saved.get(`${item.id}:${setNo}`) ?? null} onSave={(values) => onSave(setNo, values)}
        />
      ))}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  day: { gap: 22 },
  part: { gap: 18 },
  block: { gap: 12 },
  list: { gap: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stack: { gap: 8 },
  text: type.body,
});

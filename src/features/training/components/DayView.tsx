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
import { theme } from '@/core/theme';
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
import { amountText, loadTexts } from '../week-view/prescription';
import { useWeek } from '../week-view/week-provider';
import { PendingBadge } from './PendingBadge';
import { SetRow } from './SetRow';

const t = messages.training;

interface FrameProps {
  onConsent: () => void;
  onOpenPending: () => void;
  children: (data: CurrentWeek) => ReactNode;
}

/** Os seis estados e os avisos da tela do treino do dia. */
function TrainingFrame({ onConsent, onOpenPending, children }: FrameProps) {
  const { state, refresh } = useWeek();
  if (state.status !== 'ready') {
    return <RequestState state={state} offlineHelp={messages.week.offline} onRetry={() => void refresh()} onConsent={onConsent} />;
  }
  const { data, outdated } = state;
  return (
    <Page>
      {outdated === 'offline' ? <Notice>{t.offline}</Notice> : null}
      {outdated === 'offline' && isDeviceDay(data) ? <Notice>{t.deviceClock}</Notice> : null}
      {outdated && outdated !== 'offline' ? <OutdatedNotice outdated={outdated} today={data.today} data={data} /> : null}
      <PendingBadge onOpenPending={onOpenPending} />
      {children(data)}
    </Page>
  );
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
 * Aba "Hoje": a tela da HIST-ET-015, com o contador de pendências, "Começar treino", o PDF e, sem semana, o último treino (L-52).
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
  useEffect(() => {
    if (store) void openSession(store, versionId, dayIndex).then((found) => setOpen(found !== null), () => setOpen(false));
  }, [store, versionId, dayIndex]);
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
      {(data) => {
        const day = data.current ? daysOf(data.current).find((one) => one.dayIndex === dayIndex) : undefined;
        if (!data.current || !day || !hasWorkout(day)) return <StateEmpty title={messages.week.noWorkout} />;
        return <DaySession key={`${data.current.versionId}:${dayIndex}`} versionId={data.current.versionId} day={day} onFinish={onFinish} onPain={onPain} />;
      }}
    </TrainingFrame>
  );
}

function DaySession({ versionId, day, onFinish, onPain }: {
  versionId: string; day: ReturnType<typeof daysOf>[number]; onFinish: (sessionId: string) => void; onPain: (sessionId: string, exerciseId: string) => void;
}) {
  const training = useTraining();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [saved, setSaved] = useState<Map<string, SetData>>(new Map());
  const [failed, setFailed] = useState(false);
  const recorder = training?.recorder;
  const store = training?.sync.store;

  useEffect(() => {
    if (!recorder || !store) return;
    let alive = true;
    void (async () => {
      const id = await recorder.startSession(day.dayIndex, versionId);
      const sets = await setsOf(store, id);
      if (!alive) return;
      setSaved(new Map(sets.map(({ data }) => [`${data.weekItemId}:${data.setNo}`, data])));
      setSessionId(id);
    })().catch(() => setFailed(true));
    return () => {
      alive = false;
    };
  }, [recorder, store, day.dayIndex, versionId]);

  const save = useCallback(async (item: AthleteItem, setNo: number, values: { loadKg: number | null; reps: number | null; rpe: number | null; done: boolean }) => {
    if (!recorder || !sessionId) return;
    await recorder.saveSet({ sessionId, weekItemId: item.id, exerciseId: item.exerciseId, setNo, ...values });
  }, [recorder, sessionId]);

  if (failed) return <Alert>{messages.state.error}</Alert>;
  if (!training || !sessionId) return <StateLoading />;
  const offline = !training.sync.online;

  return (
    <View style={styles.day}>
      {partsOf(day).map(({ part, blocks }) => (
        <View key={part} style={styles.part}>
          {blocks.map((block) => (
            <View key={block.id} style={styles.block}>
              <Text role="heading" style={styles.blockTitle}>{block.title ?? messages.week.kinds[block.kind]}</Text>
              {[...block.items].sort((a, b) => a.position - b.position).map((item) => (
                <ItemTrainer
                  key={item.id} item={item} offline={offline} saved={saved}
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
  );
}

function ItemTrainer({ item, offline, saved, suggestionKg, onSave, onPain }: {
  item: AthleteItem; offline: boolean; saved: Map<string, SetData>; suggestionKg: number | null;
  onSave: (setNo: number, values: { loadKg: number | null; reps: number | null; rpe: number | null; done: boolean }) => Promise<void>;
  onPain: () => void;
}) {
  const { marks } = useWeek();
  const amount = amountText(item);
  const sets = Array.from({ length: item.sets ?? 1 }, (_, i) => i + 1);
  return (
    <View style={styles.item}>
      <Text style={styles.strong}>{item.exerciseName}</Text>
      {amount ? <Text style={styles.text}>{amount}</Text> : null}
      {loadTexts(item, marks).map((text) => <Text key={text} style={styles.text}>{text}</Text>)}
      {suggestionKg === null ? null : <Text style={styles.detail}>{t.lastLoad(formatKg(suggestionKg))}</Text>}
      <View style={styles.actions}>
        {item.videoQuery ? (
          <Button variant="secondary" disabled={offline} label={offline ? t.videoOffline : t.video}
            onPress={() => void Linking.openURL(videoSearchUrl(item.videoQuery ?? '')).catch(() => undefined)} />
        ) : null}
        <Button variant="secondary" label={t.pain} accessibilityLabel={t.painLabel(item.exerciseName)} onPress={onPain} />
      </View>
      {sets.map((setNo) => (
        <SetRow
          key={setNo} exerciseName={item.exerciseName} setNo={setNo} suggestionKg={suggestionKg}
          saved={saved.get(`${item.id}:${setNo}`) ?? null} onSave={(values) => onSave(setNo, values)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  day: { gap: 16 },
  part: { gap: 12 },
  block: { gap: 8, paddingTop: 12, borderTopWidth: 1, borderColor: theme.border },
  blockTitle: { fontSize: 16, fontWeight: '700', color: theme.text },
  item: { gap: 6, paddingVertical: 8 },
  list: { gap: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // Em coluna, o botão ocupa a largura da tela e o rótulo quebra a linha com a letra grande.
  stack: { gap: 8 },
  strong: { fontSize: 16, fontWeight: '600', color: theme.text },
  text: { fontSize: 16, lineHeight: 24, color: theme.text },
  detail: { fontSize: 14, lineHeight: 20, color: theme.textMuted },
});

import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { ApiClient } from '@/api/client';
import { Button } from '@/components/button';
import { Notice, Section } from '@/components/page';
import { useFeatures } from '@/core/features/features-cache';
import { messages } from '@/core/i18n/messages.pt-BR';
import { ALL, listDead } from '@/core/sync/outbox';
import { useSync } from '@/core/sync/sync-provider';
import { theme } from '@/core/theme';
import { useLocalMeals } from '../day-summary';
import { mealsAllowed, mergeServerMeals } from '../meal-store';
import { confirmAnalysis, fetchMeal, requestAnalysis, type ConfirmBody, type MealAnalysis } from './analysis-api';
import { AnalysisConfirmForm } from './analysis-confirm-form';
import { analyzeGate, failureText, pollStep, POLL_MS, SLOW_MS, type AnalyzeGate } from './analysis-state';

const t = messages.mealAnalysis;

/** Relógio da consulta. O teste troca por um relógio controlado. */
export interface PanelClock {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}
const REAL_CLOCK: PanelClock = { now: () => Date.now(), sleep: (ms) => new Promise((done) => setTimeout(done, ms)) };

type Phase =
  | { kind: 'checking' }
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'pending'; since: number; run: number }
  | { kind: 'ready'; analysis: MealAnalysis }
  | { kind: 'failed'; code: string | null }
  | { kind: 'confirmed' };

type Closed = Extract<AnalyzeGate, { show: false }>['reason'];

interface PanelProps {
  client: ApiClient;
  mealId: string;
  isAthlete: boolean;
  /** Abre a tela da autorização (b) `meal_ai`. */
  onConsent: () => void;
  /** "Preencher à mão": o formulário da refeição continua aberto, abaixo do painel. */
  onManual?: () => void;
  clock?: PanelClock;
}

/** A refeição tem alteração na fila (pendente ou em "precisa de atenção"). */
function useMealQueued(mealId: string): boolean {
  const sync = useSync();
  const [queued, setQueued] = useState(false);
  const store = sync?.store;
  const summary = sync?.summary;
  useEffect(() => {
    if (!store) return;
    let alive = true;
    void (async () => {
      const pending = (await store.outbox.peek(ALL)).some((item) => item.entity === 'meal' && item.id === mealId);
      const dead = (await listDead(store)).some((note) => note.entity === 'meal' && note.id === mealId);
      if (alive) setQueued(pending || dead);
    })().catch(() => undefined);
    return () => void (alive = false);
  }, [store, summary, mealId]);
  return queued;
}

/**
 * Painel "Analisar" da refeição (HIST-ET-024). O botão só aparece com a chave `real_photo_ai`, a autorização (b),
 * foto e internet; sem isso, o painel diz o motivo. A estimativa fica só na memória da tela: ela só vira valor da
 * refeição pela rota 87, e a refeição devolvida é a que entra no banco local.
 */
export function MealAnalysisPanel({ client, mealId, isAthlete, onConsent, onManual, clock = REAL_CLOCK }: PanelProps) {
  const sync = useSync();
  const { state } = useLocalMeals(sync);
  const features = useFeatures(client, sync?.store, sync?.online ?? false);
  const queued = useMealQueued(mealId);
  const [phase, setPhase] = useState<Phase>({ kind: 'checking' });
  const [slow, setSlow] = useState(false);
  const [refused, setRefused] = useState<Closed | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmFailure, setConfirmFailure] = useState<string | null>(null);
  const runs = useRef(0);
  const clockRef = useRef(clock);

  const meal = state.status === 'ready' ? state.meals.find(({ id }) => id === mealId) ?? null : null;
  const pack = sync?.pack ?? null;
  const gate = analyzeGate({
    realPhotoAi: features?.realPhotoAi ?? null,
    mealAi: pack?.consents.meal_ai ?? 'none',
    hasPhoto: Boolean(meal?.photoId),
    online: sync?.online ?? false,
  });
  const open = gate.show && refused === null;
  const refreshPack = sync?.refresh;

  const startPolling = useCallback(() => {
    runs.current += 1;
    setSlow(false);
    setPhase({ kind: 'pending', since: clockRef.current.now(), run: runs.current });
  }, []);

  const consentLost = useCallback(() => {
    setRefused('CONSENT_MISSING');
    void refreshPack?.();
  }, [refreshPack]);

  // Ao abrir, a tela lê a última análise da refeição: uma análise em andamento continua sendo acompanhada.
  useEffect(() => {
    if (!open || phase.kind !== 'checking') return;
    let alive = true;
    void fetchMeal(client, mealId).then((answer) => {
      if (!alive) return;
      const analysis = answer.ok ? answer.meal?.analysis ?? null : null;
      if (analysis?.status === 'pending') return startPolling();
      if (analysis?.status === 'ready') return setPhase({ kind: 'ready', analysis });
      if (analysis?.status === 'failed') return setPhase({ kind: 'failed', code: analysis.failureCode });
      setPhase({ kind: 'idle' });
    });
    return () => void (alive = false);
  }, [open, phase.kind, client, mealId, startPolling]);

  // Consulta a rota 84 a cada 2 s até `ready` ou `failed`, por até 90 s. Depois de 10 s, "Está demorando".
  const pollRun = phase.kind === 'pending' ? phase.run : 0;
  const pollSince = phase.kind === 'pending' ? phase.since : 0;
  useEffect(() => {
    if (pollRun === 0) return;
    let alive = true;
    void (async () => {
      while (alive) {
        await clockRef.current.sleep(POLL_MS);
        if (!alive) return;
        const elapsed = clockRef.current.now() - pollSince;
        const answer = await fetchMeal(client, mealId);
        if (!alive) return;
        if (!answer.ok && answer.reason === 'consent') return consentLost();
        const analysis = answer.ok ? answer.meal?.analysis ?? null : null;
        const step = pollStep(answer.ok ? analysis?.status ?? null : 'pending', elapsed);
        if (step === 'wait') {
          if (elapsed >= SLOW_MS) setSlow(true);
          continue;
        }
        if (step === 'ready' && analysis) return setPhase({ kind: 'ready', analysis });
        if (step === 'failed' || step === 'none') return setPhase(analysis?.failureCode || step === 'failed' ? { kind: 'failed', code: analysis?.failureCode ?? null } : { kind: 'idle' });
        if (step === 'confirmed') return setPhase({ kind: 'confirmed' });
        return setPhase({ kind: 'failed', code: 'AI_TIMEOUT' });
      }
    })();
    return () => void (alive = false);
  }, [pollRun, pollSince, client, mealId, consentLost]);

  async function analyze() {
    setPhase({ kind: 'sending' });
    const answer = await requestAnalysis(client, mealId);
    // CONFLICT: já existe uma análise em andamento; a tela passa a acompanhá-la.
    if (answer.ok || answer.reason === 'conflict') return startPolling();
    const closed: Partial<Record<typeof answer.reason, Closed>> = { flag_off: 'FLAG_OFF', no_photo: 'NO_PHOTO', offline: 'OFFLINE' };
    if (answer.reason === 'consent') consentLost();
    else if (closed[answer.reason]) setRefused(closed[answer.reason]!);
    else return setPhase({ kind: 'failed', code: answer.reason === 'AI_BUDGET_EXCEEDED' || answer.reason === 'AI_USER_LIMIT' ? answer.reason : null });
    setPhase({ kind: 'idle' });
  }

  function retry() {
    setRefused(null);
    void analyze();
  }

  async function confirm(body: ConfirmBody) {
    if (!sync) return;
    setConfirming(true);
    setConfirmFailure(null);
    const answer = await confirmAnalysis(client, mealId, body);
    setConfirming(false);
    if (answer.ok) {
      await mergeServerMeals(sync.store, [answer.meal]).catch(() => 0);
      await sync.reload();
      return setPhase({ kind: 'confirmed' });
    }
    if (answer.reason === 'consent') {
      consentLost();
      return setPhase({ kind: 'idle' });
    }
    if (answer.reason === 'gone') return setPhase({ kind: 'failed', code: 'GONE' });
    setConfirmFailure(answer.reason === 'invalid' ? t.invalid : answer.reason === 'offline' ? t.gate.OFFLINE : messages.state.error);
  }

  if (!isAthlete || !sync || !mealsAllowed(pack) || !meal) return null;

  const reason: Closed | null = refused ?? (gate.show ? null : gate.reason);
  return (
    <ScrollView style={styles.panel} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Section title={t.title}>
        {reason ? (
          <View style={styles.box}>
            <Notice>{t.gate[reason]}</Notice>
            {reason === 'CONSENT_MISSING' ? <Button variant="secondary" label={t.consentGo} onPress={onConsent} /> : null}
            {refused && refused !== 'CONSENT_MISSING' && gate.show ? <Button variant="link" label={t.retry} onPress={retry} /> : null}
          </View>
        ) : (
          <Body
            phase={phase} slow={slow} queued={queued} confirming={confirming} confirmFailure={confirmFailure}
            onAnalyze={() => void analyze()} onRetry={retry} onPoll={startPolling} onConfirm={(body) => void confirm(body)}
            onManual={() => {
              setPhase({ kind: 'idle' });
              onManual?.();
            }}
          />
        )}
      </Section>
    </ScrollView>
  );
}

interface BodyProps {
  phase: Phase;
  slow: boolean;
  queued: boolean;
  confirming: boolean;
  confirmFailure: string | null;
  onAnalyze: () => void;
  onRetry: () => void;
  onPoll: () => void;
  onConfirm: (body: ConfirmBody) => void;
  onManual: () => void;
}

function Body({ phase, slow, queued, confirming, confirmFailure, onAnalyze, onRetry, onPoll, onConfirm, onManual }: BodyProps) {
  if (phase.kind === 'checking') return <Notice>{messages.state.loading}</Notice>;
  if (phase.kind === 'pending') {
    return (
      <View role="status" style={styles.box}>
        <Notice>{t.pending}</Notice>
        {slow ? (
          <>
            <Notice>{t.slow}</Notice>
            <Button variant="secondary" label={t.retry} onPress={onPoll} />
          </>
        ) : null}
      </View>
    );
  }
  if (phase.kind === 'ready') {
    return <AnalysisConfirmForm analysis={phase.analysis} blocked={queued} busy={confirming} failure={confirmFailure} onConfirm={onConfirm} />;
  }
  if (phase.kind === 'failed') {
    return (
      <View role="alert" style={styles.box}>
        <Notice>{phase.code === 'GONE' ? t.gone : failureText(phase.code)}</Notice>
        <Notice>{t.kept}</Notice>
        <Button label={t.retry} disabled={queued} onPress={onRetry} />
        <Button variant="secondary" label={t.manual} onPress={onManual} />
      </View>
    );
  }
  return (
    <View style={styles.box}>
      {phase.kind === 'confirmed' ? <Notice>{t.confirmed}</Notice> : null}
      {queued ? <Notice>{t.waitSync}</Notice> : null}
      <Button label={t.analyze} busy={phase.kind === 'sending'} busyLabel={t.sending} disabled={queued} onPress={onAnalyze} />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { flexGrow: 0, maxHeight: '50%', backgroundColor: theme.background, borderBottomWidth: 1, borderColor: theme.border },
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 24, paddingVertical: 16 },
  box: { gap: 8 },
});

import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ApiClient } from '@/api/client';
import { Button } from '@/components/button';
import { Choice } from '@/components/fields';
import { LinkRow, Notice, Page, Section } from '@/components/page';
import { StateEmpty, StateError, StateForbidden, StateLoading } from '@/components/states';
import { formatDay, formatDecimal } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { useSync, type SyncValue } from '@/core/sync/sync-provider';
import { theme } from '@/core/theme';
import { MeasurementChart } from './chart';
import { MeasurementConsentGate } from './consent-gate';
import { createMeasurementRecorder } from './measurement-recorder';
import {
  fetchServerMeasurements, measurementAttention, measurementsAllowed, mergeServerMeasurements, readMeasurements,
  type LocalMeasurement, type MeasurementAttention,
} from './measurement-store';
import { METRICS, seriesFor, summarize, unitOf, type Metric } from './series';

const t = messages.measurements;

/** Valor com uma casa e a unidade: "79,6 kg". */
export const formatValue = (value: number, metric: Metric) => `${formatDecimal(value)} ${unitOf(metric)}`;
/** Diferença com sinal: "+1,2 kg", "-0,4 kg"; zero fica sem sinal. */
export function formatDelta(delta: number, metric: Metric): string {
  if (delta === 0) return formatValue(0, metric);
  return `${delta > 0 ? '+' : ''}${formatValue(delta, metric)}`;
}

export type LocalMeasurements =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; items: LocalMeasurement[]; attention: MeasurementAttention };

/** Medidas do aparelho. Lê de novo a cada mudança da fila ou do pacote. */
export function useLocalMeasurements(sync: SyncValue | null): { state: LocalMeasurements; reload: () => void } {
  const [state, setState] = useState<LocalMeasurements>({ status: 'loading' });
  const [tick, setTick] = useState(0);
  const store = sync?.store;
  const pack = sync?.pack ?? null;
  const summary = sync?.summary;
  useEffect(() => {
    if (!store) return;
    let alive = true;
    void (async () => {
      try {
        const [items, attention] = [await readMeasurements(store), await measurementAttention(store, pack)];
        if (alive) setState({ status: 'ready', items, attention });
      } catch {
        if (alive) setState({ status: 'error' });
      }
    })();
    return () => void (alive = false);
  }, [store, pack, summary, tick]);
  return { state, reload: useCallback(() => setTick((n) => n + 1), []) };
}

/**
 * Com internet e com a autorização, lê a rota 92 (todas as páginas) e guarda só o que não tem item na fila.
 * Sem internet, nada muda: a tela segue com o que está no aparelho.
 */
function useServerMeasurements(client: ApiClient, sync: SyncValue | null, reload: () => void) {
  const [forbidden, setForbidden] = useState(false);
  const allowed = measurementsAllowed(sync?.pack ?? null);
  const online = sync?.online ?? false;
  const store = sync?.store;
  const refresh = sync?.refresh;
  useEffect(() => {
    if (!store || !allowed || !online) return;
    let alive = true;
    void (async () => {
      const answer = await fetchServerMeasurements(client);
      if (!alive) return;
      if (answer.ok) {
        if ((await mergeServerMeasurements(store, answer.items).catch(() => 0)) > 0) reload();
      } else if (answer.reason === 'forbidden') setForbidden(true);
      else if (answer.reason === 'consent') void refresh?.(); // a autorização mudou em outro lugar: o pacote novo decide
    })();
    return () => void (alive = false);
  }, [client, store, allowed, online, reload, refresh]);
  return forbidden;
}

/** Avisos comuns às duas telas: sem internet, pendentes e "precisa de atenção". */
function SyncNotices({ sync, attention, onOpenPending }: { sync: SyncValue; attention: MeasurementAttention; onOpenPending: () => void }) {
  const pending = sync.summary.byEntity.measurement ?? 0;
  const consent = attention.consentHeld > 0 || attention.dead.some((note) => note.reason === 'CONSENT_REQUIRED');
  return (
    <>
      {!sync.online ? <Notice>{t.offline}</Notice> : null}
      {pending > 0 ? <View testID="measurement-pending-count"><Notice>{t.pending(pending)}</Notice></View> : null}
      {consent ? <Notice>{t.consentHeld}</Notice> : null}
      {attention.dead.length > 0 ? (
        <View style={styles.card}>
          {attention.dead.some((note) => note.reason !== 'CONSENT_REQUIRED') ? <Notice>{t.attention(attention.dead.length)}</Notice> : null}
          <LinkRow label={t.openPending} onPress={onOpenPending} />
        </View>
      ) : null}
    </>
  );
}

interface ScreenProps {
  client: ApiClient;
  /** Falso quando a conta não é de aluno. */
  isAthlete: boolean;
  onConsent: () => void;
  onOpenPending: () => void;
}

/** Os estados que valem antes da lista: sem acesso, carregando, sem autorização e erro de leitura. */
function useGate({ client, isAthlete, onConsent }: Pick<ScreenProps, 'client' | 'isAthlete' | 'onConsent'>, onLater?: () => void) {
  const sync = useSync();
  const { state, reload } = useLocalMeasurements(sync);
  const forbidden = useServerMeasurements(client, sync, reload);
  let gate: ReactElement | null = null;
  if (!isAthlete || forbidden) gate = <StateForbidden />;
  else if (!sync) gate = <StateLoading />;
  else if (!measurementsAllowed(sync.pack)) gate = <MeasurementConsentGate state={sync.pack?.consents.health_diary ?? null} onActivate={onConsent} onLater={onLater} />;
  else if (state.status === 'loading') gate = <StateLoading />;
  else if (state.status === 'error') gate = <StateError description={t.loadError} onRetry={reload} />;
  return { sync, state, gate };
}

/** Aba "Evolução": seletor de medida, gráfico, diferença para o primeiro e para o último registro e a lista dos valores. */
export function EvolutionScreen({ onAdd, onHistory, onLater, onOpenPending, ...rest }: ScreenProps & { onAdd: () => void; onHistory: () => void; onLater: () => void }) {
  const [metric, setMetric] = useState<Metric>('weightKg');
  const { sync, state, gate } = useGate(rest, onLater);
  const items = useMemo(() => (state.status === 'ready' ? state.items : []), [state]);
  const points = useMemo(() => seriesFor(items, metric), [items, metric]);
  if (gate || !sync || state.status !== 'ready') return gate ?? <StateLoading />;

  const summary = summarize(points);
  const options = METRICS.map((value) => ({ value, label: t.metrics[value] ?? value }));
  return (
    <Page title={t.title}>
      <SyncNotices sync={sync} attention={state.attention} onOpenPending={onOpenPending} />
      <Choice label={t.metric} options={options} value={metric} onChange={setMetric} />
      {summary ? (
        <>
          <MeasurementChart metric={metric} points={points} />
          <View style={styles.card} testID="measurement-summary">
            <Text style={styles.text}>{t.fromFirst(formatDelta(summary.deltaFromFirst, metric))}</Text>
            <Text style={styles.text}>{t.fromPrevious(formatDelta(summary.deltaFromPrevious, metric))}</Text>
          </View>
        </>
      ) : (
        <StateEmpty title={t.emptyChart} />
      )}
      <Button label={t.add} onPress={onAdd} />
      {points.length > 0 ? (
        <Section title={t.valuesTitle}>
          <View role="list">
            {[...points].reverse().map((point) => (
              <Text role="listitem" key={point.date} style={styles.text}>{t.valueRow(formatDay(point.date), formatValue(point.value, metric))}</Text>
            ))}
          </View>
        </Section>
      ) : null}
      {items.length > 0 ? <LinkRow label={t.history} onPress={onHistory} /> : null}
    </Page>
  );
}

/** Uma linha do histórico: data, valores, editar e apagar com confirmação. */
function HistoryRow({ m, onEdit, onRemove }: { m: LocalMeasurement; onEdit: () => void; onRemove: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const day = formatDay(m.measuredOn);
  const weight = formatValue(m.weightKg, 'weightKg');
  const values = METRICS.filter((key) => m[key] !== null).map((key) => `${t.metrics[key]} ${formatValue(m[key]!, key)}`).join(' · ');
  return (
    <View role="listitem" style={styles.card}>
      <Text role="heading" style={styles.rowTitle}>{day}</Text>
      <Text style={styles.text}>{values}</Text>
      {asking ? (
        <View role="alert" style={styles.box}>
          <Notice>{t.removeQuestion(day)}</Notice>
          <Button label={t.removeConfirm} busy={busy} onPress={() => {
            setBusy(true);
            void onRemove().finally(() => setBusy(false));
          }} />
          <Button variant="secondary" label={t.keep} onPress={() => setAsking(false)} />
        </View>
      ) : (
        <View style={styles.row}>
          <Button variant="secondary" label={t.edit} accessibilityLabel={t.editLabel(day, weight)} onPress={onEdit} />
          <Button variant="secondary" label={t.remove} accessibilityLabel={t.removeLabel(day, weight)} onPress={() => setAsking(true)} />
        </View>
      )}
    </View>
  );
}

/** Histórico por data, da mais recente para a mais antiga. Editar abre o formulário; apagar pede confirmação. */
export function HistoryScreen({ onEdit, onAdd, onOpenPending, ...rest }: ScreenProps & { onEdit: (id: string) => void; onAdd: () => void }) {
  const { sync, state, gate } = useGate(rest);
  const record = sync?.record;
  const pack = sync?.pack ?? null;
  const recorder = useMemo(() => (record ? createMeasurementRecorder({ engine: { record }, pack: () => pack }) : null), [record, pack]);
  if (gate || !sync || !recorder || state.status !== 'ready') return gate ?? <StateLoading />;
  return (
    <Page title={t.historyTitle}>
      <SyncNotices sync={sync} attention={state.attention} onOpenPending={onOpenPending} />
      {state.items.length === 0 ? (
        <StateEmpty title={t.emptyHistory} action={{ label: t.add, onPress: onAdd }} />
      ) : (
        <View role="list" style={styles.list}>
          {state.items.map((m) => (
            <HistoryRow key={`${m.id}:${m.rev}`} m={m} onEdit={() => onEdit(m.id)} onRemove={async () => void (await recorder.remove(m))} />
          ))}
        </View>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  card: { gap: 8, padding: 12, borderWidth: 1, borderColor: theme.border, borderRadius: 4 },
  box: { gap: 8 },
  list: { gap: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rowTitle: { fontSize: 16, fontWeight: '600', color: theme.text },
  text: { fontSize: 16, lineHeight: 24, color: theme.text },
});

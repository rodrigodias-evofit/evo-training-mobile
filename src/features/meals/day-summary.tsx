import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ApiClient } from '@/api/client';
import { Button } from '@/components/button';
import { LinkRow, Notice, Page, Section } from '@/components/page';
import { StateEmpty, StateError, StateForbidden, StateLoading } from '@/components/states';
import { formatDay, formatNumber, formatWeekday } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { useSync, type SyncValue } from '@/core/sync/sync-provider';
import { theme } from '@/core/theme';
import { MealConsentGate } from './consent-gate';
import {
  dayOf, fetchServerMeals, mealAttention, mealsAllowed, mealsOfDay, mergeServerMeals, readMeals, shiftDay, timeOf, timezoneOf, totalsOf,
  type LocalMeal, type MealAttention,
} from './meal-store';

const t = messages.meals;
/** A tela lê do servidor os últimos 30 dias. */
export const SERVER_DAYS = 30;

/** Cartão de resumo do dia: soma só as confirmadas e conta as sem valor. */
export function DaySummary({ meals }: { meals: LocalMeal[] }) {
  const totals = totalsOf(meals);
  const g = (n: number) => formatNumber(n);
  return (
    <View style={styles.card} accessibilityLabel={t.summaryTitle}>
      <Text role="heading" style={styles.cardTitle}>{t.summaryTitle}</Text>
      <Text testID="meal-day-totals" style={styles.text}>{t.summary(String(totals.kcal), g(totals.proteinG), g(totals.carbsG), g(totals.fatG))}</Text>
      {totals.withoutValueCount > 0 ? <Text style={styles.text}>{t.withoutValue(totals.withoutValueCount)}</Text> : null}
      <Text style={styles.help}>{t.summaryHelp}</Text>
    </View>
  );
}

export type LocalMeals =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; meals: LocalMeal[]; attention: MealAttention };

/** Refeições do aparelho. Lê de novo a cada mudança da fila ou do pacote. */
export function useLocalMeals(sync: SyncValue | null): { state: LocalMeals; reload: () => void } {
  const [state, setState] = useState<LocalMeals>({ status: 'loading' });
  const [tick, setTick] = useState(0);
  const store = sync?.store;
  const pack = sync?.pack ?? null;
  const summary = sync?.summary;
  useEffect(() => {
    if (!store) return;
    let alive = true;
    void (async () => {
      try {
        const [meals, attention] = [await readMeals(store), await mealAttention(store, pack)];
        if (alive) setState({ status: 'ready', meals, attention });
      } catch {
        if (alive) setState({ status: 'error' });
      }
    })();
    return () => void (alive = false);
  }, [store, pack, summary, tick]);
  return { state, reload: useCallback(() => setTick((n) => n + 1), []) };
}

/**
 * Com internet e com a autorização, lê a rota 84 (últimos 30 dias) e guarda só o que não tem item na fila.
 * Sem internet, nada muda: a tela segue com o que está no aparelho.
 */
function useServerMeals(client: ApiClient, sync: SyncValue | null, today: string, reload: () => void) {
  const [forbidden, setForbidden] = useState(false);
  const allowed = mealsAllowed(sync?.pack ?? null);
  const online = sync?.online ?? false;
  const store = sync?.store;
  const refresh = sync?.refresh;
  useEffect(() => {
    if (!store || !allowed || !online) return;
    let alive = true;
    void (async () => {
      const answer = await fetchServerMeals(client, shiftDay(today, -(SERVER_DAYS - 1)), today);
      if (!alive) return;
      if (answer.ok) {
        if ((await mergeServerMeals(store, answer.items).catch(() => 0)) > 0) reload();
      } else if (answer.reason === 'forbidden') setForbidden(true);
      else if (answer.reason === 'consent') void refresh?.(); // a autorização mudou em outro lugar: o pacote novo decide
    })();
    return () => void (alive = false);
  }, [client, store, allowed, online, today, reload, refresh]);
  return forbidden;
}

export interface MealsDayProps {
  client: ApiClient;
  /** Falso quando a conta não é de aluno. */
  isAthlete: boolean;
  onAdd: () => void;
  onOpen: (mealId: string) => void;
  onConsent: () => void;
  onLater: () => void;
  onOpenPending: () => void;
  now?: () => number;
}

/** Aba "Refeições": lista do dia com resumo, navegação por dia e o contador do que falta enviar. */
export function MealsDay({ client, isAthlete, onAdd, onOpen, onConsent, onLater, onOpenPending, now = Date.now }: MealsDayProps) {
  const sync = useSync();
  const tz = timezoneOf(sync?.pack ?? null);
  const today = dayOf(new Date(now()).toISOString(), tz);
  const [day, setDay] = useState(today);
  const { state, reload } = useLocalMeals(sync);
  const forbidden = useServerMeals(client, sync, today, reload);

  if (!isAthlete || forbidden) return <StateForbidden />;
  if (!sync) return <StateLoading />;
  if (!mealsAllowed(sync.pack)) return <MealConsentGate state={sync.pack?.consents.health_diary ?? null} onActivate={onConsent} onLater={onLater} />;
  if (state.status === 'loading') return <StateLoading />;
  if (state.status === 'error') return <StateError description={t.loadError} onRetry={reload} />;

  const meals = mealsOfDay(state.meals, day, tz);
  const pending = sync.summary.byEntity.meal ?? 0;
  const { attention } = state;
  return (
    <Page title={t.title}>
      {!sync.online ? <Notice>{t.offline}</Notice> : null}
      {pending > 0 ? <View testID="meal-pending-count"><Notice>{t.pending(pending)}</Notice></View> : null}
      {attention.consentHeld > 0 ? <Notice>{t.consentHeld}</Notice> : null}
      {attention.dead.length > 0 ? (
        <View style={styles.card}>
          <Notice>{attention.dead.some((note) => note.reason === 'CONSENT_REQUIRED') ? t.consentHeld : t.attention(attention.dead.length)}</Notice>
          <LinkRow label={t.openPending} onPress={onOpenPending} />
        </View>
      ) : null}
      <View style={styles.days}>
        <Button variant="secondary" label={t.previousDay} onPress={() => setDay(shiftDay(day, -1))} />
        <Text role="heading" style={styles.day} testID="meal-day">{day === today ? t.today : t.dayLabel(formatDay(day), formatWeekday(day))}</Text>
        <Button variant="secondary" label={t.nextDay} disabled={day >= today} onPress={() => setDay(shiftDay(day, 1))} />
      </View>
      <DaySummary meals={meals} />
      <Button label={t.add} onPress={onAdd} />
      {meals.length === 0 ? (
        <StateEmpty title={t.empty} description={t.emptyHelp} />
      ) : (
        <Section title={t.title}>
          <View role="list">
            {meals.map((meal) => (
              <View role="listitem" key={meal.id}>
                <LinkRow
                  label={t.rowLabel(t.kinds[meal.kind] ?? meal.kind, timeOf(meal.eatenAt, tz))}
                  detail={[meal.description, meal.kcal === null ? null : `${meal.kcal} kcal`, attention.photoDropped.has(meal.id) ? t.photoDropped : null].filter(Boolean).join(' · ')}
                  onPress={() => onOpen(meal.id)}
                />
              </View>
            ))}
          </View>
        </Section>
      )}
      {day !== today ? <Button variant="link" label={t.today} onPress={() => setDay(today)} /> : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  card: { gap: 4, padding: 12, borderWidth: 1, borderColor: theme.border, borderRadius: 4 },
  cardTitle: { fontSize: 18, fontWeight: '600', color: theme.text },
  text: { fontSize: 16, lineHeight: 24, color: theme.text },
  help: { fontSize: 14, color: theme.textMuted },
  days: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  day: { flexShrink: 1, fontSize: 16, fontWeight: '600', color: theme.text, textAlign: 'center' },
});

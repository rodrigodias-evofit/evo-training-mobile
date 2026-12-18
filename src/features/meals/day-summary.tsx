import { GlassCard, SectionLabel } from '@/components/ginga';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ApiClient } from '@/api/client';
import { Button } from '@/components/button';
import { LinkRow, Notice, Page, Section } from '@/components/page';
import { StateError, StateForbidden, StateLoading } from '@/components/states';
import { formatDay, formatNumber, formatWeekday } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { useSync, type SyncValue } from '@/core/sync/sync-provider';
import { theme, type, TOUCH_TARGET } from '@/core/theme';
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
  const values = [
    String(totals.kcal), formatNumber(totals.proteinG), formatNumber(totals.carbsG), formatNumber(totals.fatG),
  ] as const;
  return (
    <GlassCard>
      <SectionLabel title={t.summaryTitle} />
      <View accessible testID="meal-day-totals" accessibilityLabel={t.summary(...values)} style={styles.macros}>
        {values.map((value, i) => (
          <View key={t.nutrients[i]} style={styles.metric}>
            <Text style={i === 0 ? styles.energy : styles.number}>{value}</Text>
            <Text style={styles.unit}>{t.nutrients[i]}</Text>
          </View>
        ))}
      </View>
      {totals.withoutValueCount > 0 ? <Text style={type.body}>{t.withoutValue(totals.withoutValueCount)}</Text> : null}
      <Text style={type.small}>{t.summaryHelp}</Text>
    </GlassCard>
  );
}

function DayStep({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable role="button" accessibilityLabel={label} aria-disabled={disabled} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.segment, pressed && styles.pressed]}>
      <Text style={[styles.step, disabled && styles.disabled]}>{label}</Text>
    </Pressable>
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
        <GlassCard>
          <Notice>{attention.dead.some((note) => note.reason === 'CONSENT_REQUIRED') ? t.consentHeld : t.attention(attention.dead.length)}</Notice>
          <LinkRow inline label={t.openPending} onPress={onOpenPending} />
        </GlassCard>
      ) : null}
      <View style={styles.days}>
        <DayStep label={t.previousDay} onPress={() => setDay(shiftDay(day, -1))} />
        <View style={[styles.segment, styles.current]}>
          <Text role="heading" style={styles.day} testID="meal-day">{day === today ? t.today : t.dayLabel(formatDay(day), formatWeekday(day))}</Text>
        </View>
        <DayStep label={t.nextDay} disabled={day >= today} onPress={() => setDay(shiftDay(day, 1))} />
      </View>
      <DaySummary meals={meals} />
      <Button label={t.add} onPress={onAdd} />
      {meals.length === 0 ? (
        <View role="status" style={styles.empty}>
          <View aria-hidden style={styles.plate}><View style={styles.rim} /></View>
          <Text style={styles.message}>{t.empty}</Text>
          <Text style={styles.message}>{t.emptyHelp}</Text>
        </View>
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
  days: {
    flexDirection: 'row', alignItems: 'stretch', borderRadius: theme.radius.pill, padding: 4,
    borderWidth: theme.borderWidth, borderColor: theme.text, backgroundColor: theme.glass,
  },
  segment: { flex: 1, minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.pill, padding: 4 },
  pressed: { backgroundColor: theme.line },
  current: { backgroundColor: theme.text },
  day: { ...type.small, fontFamily: theme.font.bold, color: theme.surface, textAlign: 'center' },
  step: { ...type.small, fontFamily: theme.font.semi, color: theme.text, textAlign: 'center' },
  disabled: { color: theme.textMuted },
  macros: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 12, paddingVertical: 6 },
  metric: { flexGrow: 1, minWidth: '41%', gap: 2 },
  number: { ...type.screen, fontSize: 23 },
  energy: { ...type.screen, fontSize: 32 },
  unit: { ...type.small, fontSize: 11 },
  empty: { alignItems: 'center', gap: 4, paddingVertical: 24 },
  message: { ...type.detail, fontSize: 14, textAlign: 'center' },
  plate: { padding: 6, borderRadius: theme.radius.pill, borderColor: theme.textMuted, borderWidth: 2, marginBottom: 10 },
  rim: { width: 22, height: 22, borderRadius: theme.radius.pill, borderColor: theme.textMuted, borderWidth: 2 },
});

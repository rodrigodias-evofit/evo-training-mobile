import { Chip } from '@/components/ginga';
import type { ReactNode } from 'react';
import { LinkRow, Page, Paragraph, Section } from '@/components/page';
import { RequestState } from '@/components/request-state';
import { StateEmpty } from '@/components/states';
import { formatDay, formatLongDay } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import type { AthleteWeek, CurrentWeek } from './api';
import { DayView, TodayWorkout } from './day-view';
import { OutdatedNotice, RepublishedNotice } from './notices';
import { daysOf, hasWorkout, nextWorkoutOf, todayOf, type PlanDay } from './plan';
import { useWeek } from './week-provider';

/** `next` é a próxima semana publicada. */
export type WhichWeek = 'current' | 'next';

interface ScreenProps {
  /** Lê o usuário de novo. Com termo pendente, o aplicativo leva à tela de termos. */
  onConsent: () => void;
}

/** Os estados e os avisos comuns às três telas. `header` fica no topo, abaixo dos avisos de leitura antiga (HIST-ET-019). */
function WeekFrame({ onConsent, header, children, tab }: ScreenProps & { tab?: 'today' | 'week'; header?: ReactNode; children: (data: CurrentWeek) => ReactNode }) {
  const { state, refresh } = useWeek();
  if (state.status !== 'ready') {
    return <RequestState state={state} offlineHelp={messages.week.offline} onRetry={() => void refresh()} onConsent={onConsent} />;
  }
  const { data, outdated } = state;
  return (
    <Page title={tab && messages.tabs[tab]} subtitle={tab === 'today' ? formatLongDay(data.today) : undefined}>
      {outdated ? <OutdatedNotice outdated={outdated} today={data.today} data={data} /> : null}
      <RepublishedNotice data={data} />
      {header}
      {children(data)}
    </Page>
  );
}

function NoWeek() {
  const { reload } = useWeek();
  return <StateEmpty title={messages.today.emptyTitle} description={messages.today.emptyHelp} action={{ label: messages.week.reload, onPress: reload }} />;
}

/** Espaços que o treino do dia (HIST-ET-019) preenche sem refazer a tela. */
export interface TodaySlots {
  /** Topo da tela: o contador de pendências. */
  header?: ReactNode;
  /** Embaixo do dia de hoje: "Iniciar treino". */
  todayActions?: (day: PlanDay, data: CurrentWeek) => ReactNode;
  /** Fim da tela: "Baixar PDF da semana". */
  footer?: (data: CurrentWeek) => ReactNode;
  /** Antes do aviso de semana não publicada: o último treino registrado (L-52). */
  beforeNoWeek?: ReactNode;
}

/** Aba "Hoje": o treino de hoje ou, sem treino hoje, o próximo dia com treino. */
export const TodayScreen = ({ onConsent, header, todayActions, footer, beforeNoWeek }: ScreenProps & TodaySlots) => (
  <WeekFrame onConsent={onConsent} header={header} tab="today">
    {(data) => {
      if (!data.current && !data.next) return <>{beforeNoWeek}<NoWeek /></>;
      const today = todayOf(data);
      if (data.current && today && hasWorkout(today)) {
        return (
          <>
            <TodayWorkout day={today} versionId={data.current.versionId}>{todayActions?.(today, data)}</TodayWorkout>
            {footer?.(data)}
          </>
        );
      }
      const next = nextWorkoutOf(data);
      const why = today ? messages.week.restToday : data.current ? messages.week.over : messages.week.beforeStart;
      return (
        <>
          <Paragraph>{why}</Paragraph>
          {next ? <Section title={messages.week.nextWorkout}><DayView day={next} isToday={false} /></Section> : null}
          {next || data.next ? null : <Paragraph>{messages.week.noNext}</Paragraph>}
          {footer?.(data)}
        </>
      );
    }}
  </WeekFrame>
);

/** Aba "Semana": o dia de hoje primeiro, os outros dias na ordem e, embaixo, a próxima semana. */
export function WeekScreen({ onConsent, onOpenDay }: ScreenProps & { onOpenDay: (dayIndex: number, which: WhichWeek) => void }) {
  const card = (day: PlanDay, which: WhichWeek, isToday: boolean) => (
    <DayView key={day.dayIndex} day={day} isToday={isToday} short>
      {hasWorkout(day) ? (
        <LinkRow inline
          label={which === 'next' ? messages.week.openNextDay(day.dayIndex) : messages.week.openDay(day.dayIndex)}
          onPress={() => onOpenDay(day.dayIndex, which)}
        />
      ) : null}
    </DayView>
  );
  const intent = (week: AthleteWeek) => <Chip>{messages.week.intent(messages.week.intents[week.intent])}</Chip>;
  return (
    <WeekFrame onConsent={onConsent} tab="week">
      {(data) => {
        const { current, next } = data;
        const today = todayOf(data);
        return (
          <>
            {!current && !next ? <NoWeek /> : null}
            {current ? (
              <Section title={messages.week.weekOf(formatDay(current.startDate))}>
                {intent(current)}
                {today ? card(today, 'current', true) : <Paragraph>{messages.week.over}</Paragraph>}
                {daysOf(current).filter(({ dayIndex }) => dayIndex !== today?.dayIndex).map((day) => card(day, 'current', false))}
              </Section>
            ) : null}
            {next ? (
              <Section title={messages.week.nextWeekOf(formatDay(next.startDate))}>
                {intent(next)}
                {daysOf(next).map((day) => card(day, 'next', false))}
              </Section>
            ) : null}
          </>
        );
      }}
    </WeekFrame>
  );
}

/** Um dia completo, aberto pela aba "Semana". */
export const DayScreen = ({ onConsent, dayIndex, which }: ScreenProps & { dayIndex: number; which: WhichWeek }) => (
  <WeekFrame onConsent={onConsent}>
    {(data) => {
      const today = which === 'current' ? todayOf(data) : null;
      const week = data[which];
      const day = today?.dayIndex === dayIndex ? today : week && daysOf(week).find((one) => one.dayIndex === dayIndex);
      return day && hasWorkout(day) ? <DayView day={day} isToday={day === today} /> : <StateEmpty title={messages.week.noWorkout} />;
    }}
  </WeekFrame>
);

import { GlassCard } from '@/components/ginga';
import { StyleSheet, Text } from 'react-native';
import { Button } from '@/components/button';
import { Notice } from '@/components/page';
import { formatDay } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { isDeviceDay } from '../offline-week';
import type { CurrentWeek } from './api';
import { useWeek, type Outdated } from './week-provider';

/** A semana republicada, com o resumo da API. Some quando o aluno confirma que leu, e volta só em outra versão. */
export function RepublishedNotice({ data: { republished, current } }: { data: CurrentWeek }) {
  const { readVersionId, confirmRead } = useWeek();
  if (!republished || !current || current.versionId === readVersionId) return null;
  return (
    <GlassCard>
      <Notice>{messages.week.republished}</Notice>
      {current.changeSummary ? <Text style={styles.text}>{current.changeSummary}</Text> : null}
      <Button variant="secondary" label={messages.week.republishedRead} onPress={() => confirmRead(current.versionId)} />
    </GlassCard>
  );
}

/** A tela mostra uma leitura antiga. O texto diz o dia da leitura, porque o selo "Hoje" é daquele dia. */
export function OutdatedNotice({ outdated, today, data }: { outdated: Outdated; today: string; data?: CurrentWeek }) {
  const { refresh } = useWeek();
  // Sem internet, o dia pode vir do relógio do aparelho (L-106). A próxima leitura da API corrige.
  const deviceDay = data !== undefined && isDeviceDay(data);
  return (
    <GlassCard>
      <Notice>{messages.week.outdated[outdated]}</Notice>
      <Text style={styles.text}>{deviceDay ? messages.training.deviceClock : messages.week.readOn(formatDay(today))}</Text>
      {outdated === 'updating' ? null : <Button variant="secondary" label={messages.state.retry} onPress={() => void refresh()} />}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  text: { fontFamily: theme.font.body, fontSize: 14, lineHeight: 20, color: theme.text },
});

import { GlassCard } from '@/components/ginga';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Alert, Page, Paragraph } from '@/components/page';
import { refusalText, useLoad, useSending } from '@/components/request';
import { RequestState } from '@/components/request-state';
import { StateEmpty } from '@/components/states';
import { formatDate, formatTime } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import type { AccessEvent, AccessPage, PrivacyApi } from './privacy-api';

const t = messages.privacy.access;

/** "Fulano (treinador) viu seus dados de saúde em 10/01/2027 às 14:32". Nenhum id ou dado do acesso além disso. */
export const accessLine = (event: AccessEvent) =>
  t.line(event.actorName, t.role[event.actorRole] ?? event.actorRole, t.action[event.scope] ?? t.action.other!, formatDate(event.at), formatTime(event.at));

/** Junta a página nova à lista, sem repetir um acesso que já está na tela. */
export function appendPage(current: readonly AccessEvent[], next: readonly AccessEvent[]): AccessEvent[] {
  const seen = new Set(current.map(({ id }) => id));
  return [...current, ...next.filter(({ id }) => !seen.has(id))];
}

interface AccessListProps {
  api: Pick<PrivacyApi, 'accessHistory'>;
  /** Leva ao aceite que falta (termos). */
  onConsent: () => void;
}

/** Histórico de acesso (rota 102): lista paginada, com os seis estados. A API só devolve os acessos aos dados do próprio aluno. */
export function AccessList({ api, onConsent }: AccessListProps) {
  const load = useCallback(() => api.accessHistory(null), [api]);
  const { state, reload } = useLoad(load);
  // As páginas seguintes valem só para a primeira página que as trouxe: "Tentar de novo" recomeça a lista.
  const [extra, setExtra] = useState<{ from: AccessPage; items: AccessEvent[]; cursor: string | null } | null>(null);
  const [error, setError] = useState<{ from: AccessPage; text: string } | null>(null);
  const { sending, run } = useSending();

  if (state.status !== 'ready') return <RequestState state={state} offlineHelp={t.offline} onRetry={reload} onConsent={onConsent} />;
  const first = state.data;
  if (first.items.length === 0) {
    return <Page><StateEmpty title={t.empty} action={{ label: t.refresh, onPress: () => void reload() }} /></Page>;
  }
  const loaded = extra?.from === first ? extra : null;
  const items = loaded ? loaded.items : first.items;
  const cursor = loaded ? loaded.cursor : first.nextCursor;

  const more = () => run(async () => {
    if (!cursor) return;
    const answer = await api.accessHistory(cursor);
    if (!answer.ok) return setError({ from: first, text: refusalText(answer.refusal, t.offline) });
    setError(null);
    setExtra({ from: first, items: appendPage(items, answer.data.items), cursor: answer.data.nextCursor });
  });

  return (
    <Page>
      <Paragraph>{t.intro}</Paragraph>
      <View role="list">
        {items.map((event) => (
          <GlassCard role="listitem" key={event.id} style={styles.row}>
            <Text style={styles.text}>{accessLine(event)}</Text>
          </GlassCard>
        ))}
      </View>
      <Alert>{error?.from === first ? error.text : null}</Alert>
      {cursor ? <Button variant="secondary" label={t.more} busyLabel={t.loadingMore} busy={sending} onPress={() => void more()} /> : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  row: { marginBottom: 10 },
  text: { fontFamily: theme.font.body, fontSize: 15, lineHeight: 22, color: theme.text },
});

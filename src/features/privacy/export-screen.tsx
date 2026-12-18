import { GlassCard } from '@/components/ginga';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Field } from '@/components/fields';
import { Alert, Notice, Page, Paragraph } from '@/components/page';
import { useLoad, useSending } from '@/components/request';
import { RequestState } from '@/components/request-state';
import { StateEmpty } from '@/components/states';
import type { LocalStore } from '@/core/db/local-store';
import { formatDate, formatTime } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { absoluteLink, failureLines, linkFailure, megabytes, requestBlock, requestFailureText, viewOf } from './export-state';
import { readSavedNotice, saveNotice, type ExportItem, type PrivacyApi } from './privacy-api';

const t = messages.privacy;

interface ExportScreenProps {
  api: Pick<PrivacyApi, 'listExports' | 'requestExport' | 'exportLink' | 'notice'>;
  /** Banco local: a última cópia do aviso traz o e-mail do contato de privacidade. */
  store: LocalStore | null;
  online: boolean;
  /** Endereço da API. O link da rota 99 é relativo. */
  baseUrl: string;
  /** Abre o link no navegador do sistema. O link não fica guardado. */
  openUrl: (url: string) => Promise<unknown>;
  onConsent: () => void;
}

/** O e-mail do contato de privacidade, lido só quando uma cópia passou do limite. */
function useContactEmail(api: ExportScreenProps['api'], store: LocalStore | null, wanted: boolean, online: boolean) {
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => {
    if (!wanted || email) return;
    let alive = true;
    void (async () => {
      const saved = store ? await readSavedNotice(store) : null;
      if (saved) return alive && setEmail(saved.contact.email);
      if (!online) return;
      const answer = await api.notice();
      if (!answer.ok || !alive) return;
      setEmail(answer.data.contact.email);
      if (store) await saveNotice(store, answer.data).catch(() => undefined);
    })();
    return () => void (alive = false);
  }, [api, store, wanted, online, email]);
  return email;
}

/** "Baixar meus dados" (rotas 97, 98 e 99). Baixar pede a senha de novo; a senha sai da tela a cada tentativa. */
export function ExportScreen({ api, store, online, baseUrl, openUrl, onConsent }: ExportScreenProps) {
  const load = useCallback(() => api.listExports(), [api]);
  const { state, reload, setData } = useLoad(load);
  const { sending, run } = useSending();
  const [asking, setAsking] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const items = state.status === 'ready' ? state.data.items : [];
  const contact = useContactEmail(api, store, items.some((item) => item.status === 'failed' && item.failureCode === 'EXPORT_TOO_LARGE'), online);

  if (state.status !== 'ready') return <RequestState state={state} offlineHelp={t.export.offline} onRetry={reload} onConsent={onConsent} />;
  const blocked = requestBlock(online, items);

  const refreshList = async () => {
    const list = await api.listExports();
    if (list.ok) setData(list.data);
  };

  const request = () => run(async () => {
    setError(null);
    setDone(null);
    const answer = await api.requestExport();
    if (!answer.ok) {
      setError(requestFailureText(answer.refusal));
      if (answer.refusal.status === 409) await refreshList();
      return;
    }
    setDone(t.export.requested);
    await refreshList();
  });

  const close = () => {
    setAsking(null);
    setPassword('');
  };

  const download = (exportId: string) => run(async () => {
    setDone(null);
    if (!password) return setError(t.passwordRequired);
    const typed = password;
    setPassword(''); // a senha não fica na tela depois da tentativa
    const answer = await api.exportLink(exportId, typed);
    if (!answer.ok) {
      const failure = linkFailure(answer.refusal);
      setError(failure.text);
      if (failure.reload) {
        close();
        await refreshList();
      }
      return;
    }
    const url = absoluteLink(baseUrl, answer.data.url);
    close();
    if (!url) return setError(messages.state.error);
    setError(null);
    const opened = await openUrl(url).then(() => true, () => false);
    if (opened) setDone(t.export.opened);
    else setError(t.export.openFailed);
  });

  const row = (item: ExportItem) => {
    const view = viewOf(item.status);
    const when = [formatDate(item.createdAt), formatTime(item.createdAt)] as const;
    return (
      <GlassCard role="listitem" key={item.id} style={styles.item}>
        <Text style={styles.status}>{t.export.statusLine(t.export.status[view])}</Text>
        <Text style={styles.detail}>{t.export.requestedAt(...when)}</Text>
        {view === 'ready' && item.expiresAt ? <Text style={styles.detail}>{t.export.availableUntil(formatDate(item.expiresAt), formatTime(item.expiresAt))}</Text> : null}
        {view === 'ready' && item.bytes !== null ? <Text style={styles.detail}>{t.export.size(megabytes(item.bytes))}</Text> : null}
        {view === 'failed' ? failureLines(item.failureCode, contact).map((line) => <Text key={line} style={styles.text}>{line}</Text>) : null}
        {view === 'ready' && asking !== item.id ? (
          <Button
            variant="secondary" label={t.export.download} accessibilityLabel={t.export.downloadLabel(...when)} disabled={!online} busy={sending}
            onPress={() => {
              setError(null);
              setDone(null);
              setPassword('');
              setAsking(item.id);
            }}
          />
        ) : null}
        {view === 'ready' && asking === item.id ? (
          <View style={styles.ask}>
            <Text style={styles.text}>{t.export.confirmTitle}</Text>
            <Field
              label={t.password} value={password} onChangeText={setPassword} secureTextEntry autoComplete="off" importantForAutofill="no"
              onSubmitEditing={() => void download(item.id)}
            />
            <Button label={t.export.confirm} busyLabel={t.export.confirming} busy={sending} disabled={!online} onPress={() => void download(item.id)} />
            <Button variant="link" label={t.export.cancel} disabled={sending} onPress={close} />
          </View>
        ) : null}
      </GlassCard>
    );
  };

  return (
    <Page>
      <Paragraph>{t.export.intro}</Paragraph>
      {blocked ? <Notice>{blocked}</Notice> : null}
      <Button label={t.export.request} busyLabel={t.export.requesting} busy={sending} disabled={blocked !== null} onPress={() => void request()} />
      <Alert>{error}</Alert>
      {done ? <Notice>{done}</Notice> : null}
      {items.length === 0 ? (
        <StateEmpty title={t.export.empty} />
      ) : (
        <View role="list">{items.map(row)}</View>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  item: { gap: 4, marginBottom: 10 },
  ask: { gap: 8, paddingTop: 8 },
  status: { fontSize: 15, fontFamily: theme.font.semi, color: theme.text },
  text: { fontFamily: theme.font.body, fontSize: 15, lineHeight: 22, color: theme.text },
  detail: { fontFamily: theme.font.body, fontSize: 14, color: theme.textMuted },
});

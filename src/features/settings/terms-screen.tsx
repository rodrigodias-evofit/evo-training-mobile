import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { StateEmpty } from '@/components/states';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, TOUCH_TARGET } from '@/core/theme';
import { ActionButton } from './action-button';
import { request, useLoad } from './request';
import { RequestState } from './request-state';

type TermsDocument = components['schemas']['TermsDocument'];

interface TermsScreenProps {
  client: ApiClient;
  /** Lê o usuário de novo. Devolve `false` quando a API não respondeu. */
  onAccepted: () => Promise<boolean>;
  onLeave: () => Promise<void>;
}

export function TermsScreen({ client, onAccepted, onLeave }: TermsScreenProps) {
  const load = useCallback(() => request(client.GET('/v1/me/terms')), [client]);
  const { state, reload } = useLoad(load);
  const [checked, setChecked] = useState<TermsDocument['docKind'][]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  /** Devolve o texto do erro, ou `null` quando a API gravou todos os aceites. */
  async function accept(documents: TermsDocument[]): Promise<string | null> {
    for (const { docKind, version } of documents) {
      const outcome = await request(client.POST('/v1/me/terms-acceptances', { body: { docKind, version } }));
      if (outcome.ok) continue;
      if (outcome.status === 422) {
        // A equipe publicou outra versão. O aceite vale só para o texto que a pessoa leu.
        setChecked([]);
        void reload();
        return messages.terms.outdated;
      }
      return outcome.failure === 'offline' ? messages.state.offline : messages.state.error;
    }
    return (await onAccepted()) ? null : messages.state.error;
  }

  async function run(action: () => Promise<string | null>) {
    if (sending) return;
    setSending(true);
    setError(null);
    setError(await action().catch(() => messages.state.error));
    setSending(false);
  }

  const leave = () => run(async () => {
    await onLeave();
    return null;
  });
  const alert = error ? <Text role="alert" accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text> : null;
  const leaveButton = <ActionButton secondary label={messages.terms.leave} busy={sending} onPress={leave} />;

  if (state.status !== 'ready') {
    return (
      <View style={styles.full}>
        <RequestState state={state} offlineHelp={messages.terms.offline} onRetry={reload} onConsent={reload} />
        <View style={styles.footer}>{alert}{leaveButton}</View>
      </View>
    );
  }

  const pending = state.data.documents.filter((document) => !document.accepted);
  if (pending.length === 0) {
    return (
      <View style={styles.full}>
        <StateEmpty title={messages.terms.empty} action={{ label: messages.terms.submit, onPress: () => void run(() => accept([])) }} />
        <View style={styles.footer}>{alert}{leaveButton}</View>
      </View>
    );
  }

  const allChecked = pending.every(({ docKind }) => checked.includes(docKind));
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text role="heading" style={styles.title}>{messages.terms.title}</Text>
      <Text style={styles.text}>{messages.terms.intro}</Text>
      {pending.map(({ docKind, version, bodyPt }) => {
        const on = checked.includes(docKind);
        return (
          <View key={`${docKind}-${version}`} style={styles.document}>
            <Text role="heading" style={styles.docTitle}>{messages.terms.docTitle[docKind]}</Text>
            <Text style={styles.text}>{bodyPt}</Text>
            <Pressable
              role="checkbox"
              aria-checked={on}
              accessibilityLabel={`${messages.terms.accept}: ${messages.terms.docTitle[docKind]}`}
              onPress={() => setChecked(on ? checked.filter((kind) => kind !== docKind) : [...checked, docKind])}
              style={styles.check}
            >
              <View style={[styles.box, on && styles.boxOn]}>{on ? <Text style={styles.mark}>✓</Text> : null}</View>
              <Text style={styles.checkText}>{messages.terms.accept}</Text>
            </Pressable>
          </View>
        );
      })}
      {alert}
      <View style={styles.actions}>
        <ActionButton
          label={sending ? messages.terms.submitting : messages.terms.submit}
          accessibilityLabel={messages.terms.submit}
          disabled={!allChecked}
          busy={sending}
          onPress={() => void run(() => accept(pending))}
        />
        {leaveButton}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: theme.background },
  footer: { padding: 24, gap: 12 },
  page: { flexGrow: 1, width: '100%', maxWidth: 640, alignSelf: 'center', padding: 24, backgroundColor: theme.background },
  title: { fontSize: 24, fontWeight: '700', color: theme.text },
  document: { marginTop: 24 },
  docTitle: { fontSize: 18, fontWeight: '600', color: theme.text },
  text: { marginTop: 8, fontSize: 16, lineHeight: 24, color: theme.text },
  check: { marginTop: 8, minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, flexDirection: 'row', alignItems: 'center', gap: 12 },
  box: {
    width: 24, height: 24, borderWidth: 2, borderColor: theme.border, borderRadius: 4,
    alignItems: 'center', justifyContent: 'center',
  },
  boxOn: { backgroundColor: theme.accent },
  mark: { fontSize: 16, lineHeight: 20, fontWeight: '700', color: theme.accentFg },
  checkText: { fontSize: 16, color: theme.text },
  error: { marginTop: 16, fontSize: 14, color: theme.danger },
  actions: { marginTop: 24, gap: 12 },
});

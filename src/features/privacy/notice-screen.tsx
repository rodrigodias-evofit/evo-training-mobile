import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Notice, Page, Paragraph, Section } from '@/components/page';
import { useLoad, type Answer } from '@/components/request';
import { RequestState } from '@/components/request-state';
import { StateEmpty } from '@/components/states';
import type { LocalStore } from '@/core/db/local-store';
import { formatDay } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { readSavedNotice, saveNotice, type PrivacyApi, type PrivacyNotice } from './privacy-api';

const t = messages.privacy.notice;

/** `copy`: a API não respondeu e a tela mostra a última cópia guardada no aparelho. */
export interface NoticeView {
  notice: PrivacyNotice;
  copy: 'offline' | 'error' | null;
}

/** Lê o aviso na API e guarda a cópia. Sem resposta, vale a última cópia guardada; sem cópia, a recusa. */
export async function loadNotice(api: Pick<PrivacyApi, 'notice'>, store: LocalStore | null): Promise<Answer<NoticeView>> {
  const answer = await api.notice();
  if (answer.ok) {
    if (store) await saveNotice(store, answer.data).catch(() => undefined);
    return { ok: true, data: { notice: answer.data, copy: null } };
  }
  const saved = store ? await readSavedNotice(store) : null;
  if (!saved) return answer;
  return { ok: true, data: { notice: saved, copy: answer.refusal.failure === 'offline' ? 'offline' : 'error' } };
}

interface NoticeScreenProps {
  api: Pick<PrivacyApi, 'notice'>;
  store: LocalStore | null;
  onConsent: () => void;
}

/** Aviso de privacidade (rota 103), com o contato. Sem internet, mostra a última cópia guardada. */
export function NoticeScreen({ api, store, onConsent }: NoticeScreenProps) {
  const load = useCallback(() => loadNotice(api, store), [api, store]);
  const { state, reload } = useLoad(load);
  if (state.status !== 'ready') return <RequestState state={state} offlineHelp={t.offline} onRetry={reload} onConsent={onConsent} />;
  const { notice, copy } = state.data;
  if (notice.sections.length === 0) return <Page><StateEmpty title={t.empty} action={{ label: messages.state.retry, onPress: () => void reload() }} /></Page>;
  return (
    <Page>
      {copy === 'offline' ? <Notice>{t.savedCopy}</Notice> : null}
      {copy === 'error' ? <Notice>{t.savedCopyError}</Notice> : null}
      <Text style={styles.detail}>{t.version(notice.version, formatDay(notice.updatedAt))}</Text>
      {notice.sections.map((section) => (
        <Section key={section.title} title={section.title}>
          <Paragraph>{section.body}</Paragraph>
        </Section>
      ))}
      <Section title={t.consentsTitle}>
        <View role="list">
          {notice.consents.map((consent) => (
            <View role="listitem" key={consent.kind} style={styles.consent}>
              <Text style={styles.label}>{consent.label}</Text>
              <Text style={styles.text}>{consent.description}</Text>
            </View>
          ))}
        </View>
      </Section>
      <Section title={t.contactTitle}>
        <Paragraph>{t.contact(notice.contact.name, notice.contact.email)}</Paragraph>
      </Section>
    </Page>
  );
}

const styles = StyleSheet.create({
  consent: { gap: 2, paddingVertical: 8 },
  label: { fontSize: 15, fontFamily: theme.font.semi, color: theme.text },
  text: { fontFamily: theme.font.body, fontSize: 15, lineHeight: 22, color: theme.text },
  detail: { fontFamily: theme.font.body, fontSize: 14, color: theme.textMuted },
});

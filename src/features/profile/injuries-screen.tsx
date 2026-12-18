import { GlassCard } from '@/components/ginga';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { Button } from '@/components/button';
import { Choice, Field, PrivateField } from '@/components/fields';
import { Alert, Notice, Page, Paragraph, Section, SlowNotice } from '@/components/page';
import { call, refusalText, useLoad, useSending, type Refusal } from '@/components/request';
import { RequestState } from '@/components/request-state';
import { StateEmpty } from '@/components/states';
import { formatDay } from '@/core/i18n/format';
import { maskDate, parseDate, todayInBrasilia } from '@/core/i18n/input';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';

type Injury = components['schemas']['AthleteInjury'];
type Region = Injury['region'];

const REGIONS = (Object.keys(messages.injuries.regions) as Region[]).map((value) => ({ value, label: messages.injuries.regions[value] }));
const ME = { athleteId: 'me' };

/** O que a pessoa digita. Dado de saúde: fica só na memória desta tela, e nunca no aparelho nem no log. */
interface Draft {
  region: Region | null;
  /** Vazio quando a pessoa não escolhe um movimento. */
  pattern: string;
  note: string;
  startedOn: string;
}
type Errors = Partial<Record<'region' | 'startedOn' | 'form', string>>;

interface InjuriesScreenProps {
  client: ApiClient;
  /** Muda quando a pessoa volta para a tela. A lista é lida de novo, e o que ela digitou continua. */
  visit?: number;
  /** Abre a autorização de dados de saúde. */
  onConsent: () => void;
}

export function InjuriesScreen({ client, visit = 0, onConsent }: InjuriesScreenProps) {
  const load = useCallback(async () => {
    void visit; // cada volta para a tela lê a lista de novo
    const [list, meta] = await Promise.all([
      call(client.GET('/v1/athletes/{athleteId}/injuries', { params: { path: ME } }), 200), call(client.GET('/v1/catalog/meta'), 200),
    ]);
    if (!list.ok) return list;
    return meta.ok ? { ok: true as const, data: { ...list.data, patterns: meta.data.patterns } } : meta;
  }, [client, visit]);
  const { state, reload, setData } = useLoad(load);
  const { sending, slow, run } = useSending();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [listError, setListError] = useState<string | null>(null);
  const [soon, setSoon] = useState(false);
  /** Encerrar volta a liberar exercícios para a região: a pessoa confirma antes. */
  const [asking, setAsking] = useState<string | null>(null);

  if (state.status !== 'ready') {
    return (
      <RequestState state={state} offlineHelp={messages.injuries.offline} onRetry={reload} consent={messages.consentHealth} onConsent={onConsent} />
    );
  }
  const { data } = state;
  const { patterns, hiddenByConsent: hidden } = data;
  const injuries = hidden ? [] : data.injuries;
  const patternName = (code: string) => patterns.find((pattern) => pattern.code === code)?.namePt ?? code;

  /** A API recusou por falta da autorização: a lista some, e o que a pessoa digitou fica. */
  function consentMissing({ failure }: Refusal) {
    if (failure !== 'consent') return false;
    setData({ ...data, injuries: [], hiddenByConsent: true });
    return true;
  }

  const save = ({ region, pattern, note, startedOn }: Draft) => run(async () => {
    const date = parseDate(startedOn);
    setErrors({ region: region ? undefined : messages.injuries.regionRequired, startedOn: date ? undefined : messages.dates.invalid });
    if (!region || !date) return;
    const body = { region, startedOn: date, ...(pattern ? { patternCode: pattern } : {}), ...(note.trim() ? { note: note.trim() } : {}) };
    const answer = await call(client.POST('/v1/athletes/{athleteId}/injuries', { params: { path: ME }, body }), 201);
    if (answer.ok) {
      setDraft(null);
      return void reload();
    }
    const { refusal } = answer;
    if (consentMissing(refusal)) return;
    if (refusal.status === 422 && date > todayInBrasilia()) return setErrors({ startedOn: messages.dates.future });
    setErrors({ form: refusal.status === 409 ? messages.injuries.conflict : refusalText(refusal, messages.injuries.notSaved) });
  });

  const end = (injury: Injury) => run(async () => {
    setListError(null);
    const params = { path: { ...ME, injuryId: injury.id } };
    const answer = await call(client.PATCH('/v1/athletes/{athleteId}/injuries/{injuryId}', { params, body: { status: 'closed' } }), 200);
    setAsking(null);
    if (answer.ok) return void reload();
    const { refusal } = answer;
    if (consentMissing(refusal)) return;
    if (refusal.status !== 404 && refusal.status !== 422) return setListError(refusalText(refusal, messages.injuries.notEnded));
    setListError(messages.injuries.listChanged); // outra pessoa já encerrou ou apagou esta lesão
    void reload();
  });

  function open() {
    setErrors({});
    setDraft({ region: null, pattern: '', note: '', startedOn: formatDay(todayInBrasilia()) });
  }

  return (
    <Page>
      <Paragraph>{messages.injuries.doctor}</Paragraph>
      {hidden ? (
        <GlassCard>
          <Alert>{messages.injuries.hidden}</Alert>
          <Button label={messages.injuries.activate} onPress={onConsent} />
          <Button variant="secondary" label={messages.injuries.export} onPress={() => setSoon(true)} />
          <Button variant="secondary" label={messages.injuries.erase} onPress={() => setSoon(true)} />
          {soon ? <Notice>{messages.injuries.soon}</Notice> : null}
        </GlassCard>
      ) : null}
      <Alert>{listError}</Alert>
      <SlowNotice slow={slow} />

      {draft ? (
        <InjuryForm
          draft={draft} errors={errors} patterns={patterns} disabled={hidden} sending={sending}
          onChange={(change) => setDraft({ ...draft, ...change })} onSave={() => void save(draft)} onCancel={() => setDraft(null)}
        />
      ) : (
        <Button label={messages.injuries.add} disabled={hidden} onPress={open} />
      )}

      {!hidden && injuries.length === 0 && !draft ? <StateEmpty title={messages.injuries.empty} /> : null}
      <View role="list">
        {injuries.map((injury) => (
          <GlassCard role="listitem" key={injury.id} style={styles.injury}>
            <View style={styles.info}>
              <Text style={styles.name}>{messages.injuries.regions[injury.region]}</Text>
              <Text style={styles.badge}>{injury.status === 'active' ? messages.injuries.active : messages.injuries.closed}</Text>
              {injury.patternCode ? <Text style={styles.detail}>{patternName(injury.patternCode)}</Text> : null}
              <Text style={styles.detail}>{messages.injuries.since(formatDay(injury.startedOn))}</Text>
              {injury.closedOn ? <Text style={styles.detail}>{messages.injuries.until(formatDay(injury.closedOn))}</Text> : null}
              {injury.note ? <Text style={styles.note}>{injury.note}</Text> : null}
            </View>
            {injury.status === 'active' && asking === injury.id ? (
              <View style={styles.ask}>
                <Alert>{messages.injuries.endAsk}</Alert>
                <Button label={messages.injuries.endYes} busyLabel={messages.injuries.saving} busy={sending} onPress={() => void end(injury)} />
                <Button variant="secondary" label={messages.injuries.endNo} busy={sending} onPress={() => setAsking(null)} />
              </View>
            ) : null}
            {injury.status === 'active' && asking !== injury.id ? (
              <Button
                variant="secondary" label={messages.injuries.end} busy={sending} onPress={() => setAsking(injury.id)}
                accessibilityLabel={messages.injuries.endLabel(messages.injuries.regions[injury.region], formatDay(injury.startedOn))}
              />
            ) : null}
          </GlassCard>
        ))}
      </View>
    </Page>
  );
}

interface InjuryFormProps {
  draft: Draft;
  errors: Errors;
  patterns: components['schemas']['CatalogMeta']['patterns'];
  /** Sem a autorização, a pessoa vê o que digitou, mas não salva. */
  disabled: boolean;
  sending: boolean;
  onChange: (change: Partial<Draft>) => void;
  onSave: () => void;
  onCancel: () => void;
}

function InjuryForm({ draft, errors, patterns, disabled, sending, onChange, onSave, onCancel }: InjuryFormProps) {
  return (
    <Section title={messages.injuries.add}>
      <Choice label={messages.injuries.region} options={REGIONS} value={draft.region} error={errors.region} onChange={(region) => onChange({ region })} />
      {draft.region === 'other' ? <Notice>{messages.injuries.otherHelp}</Notice> : null}
      <Choice
        label={messages.injuries.pattern} value={draft.pattern} onChange={(pattern) => onChange({ pattern })}
        options={[{ value: '', label: messages.injuries.noPattern }, ...patterns.map(({ code, namePt }) => ({ value: code, label: namePt }))]}
      />
      <PrivateField
        label={messages.injuries.note} help={messages.injuries.noteHelp} value={draft.note} onChangeText={(note) => onChange({ note })}
        multiline maxLength={300} autoCapitalize="sentences"
      />
      <Field
        label={messages.injuries.startedOn} help={messages.dates.format} value={draft.startedOn} error={errors.startedOn}
        onChangeText={(text) => onChange({ startedOn: maskDate(text) })} keyboardType="number-pad" autoComplete="off"
      />
      <Alert>{errors.form}</Alert>
      <Button label={messages.injuries.save} busyLabel={messages.injuries.saving} disabled={disabled} busy={sending} onPress={onSave} />
      <Button variant="link" label={messages.injuries.cancel} busy={sending} onPress={onCancel} />
    </Section>
  );
}

const styles = StyleSheet.create({
  ask: { flexBasis: '100%', gap: 8 },
  injury: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 10 },
  info: { flexGrow: 1, flexBasis: 145, gap: 2 },
  name: { fontSize: 15, fontFamily: theme.font.semi, color: theme.text },
  badge: { fontSize: 14, fontFamily: theme.font.semi, color: theme.textMuted },
  detail: { fontFamily: theme.font.body, fontSize: 14, color: theme.textMuted },
  note: { fontFamily: theme.font.body, fontSize: 14, color: theme.text },
});

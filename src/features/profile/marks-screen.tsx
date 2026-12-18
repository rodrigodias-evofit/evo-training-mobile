import { GlassCard } from '@/components/ginga';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { Button } from '@/components/button';
import { Choice, Field } from '@/components/fields';
import { Alert, Notice, Page, Paragraph, SlowNotice } from '@/components/page';
import { call, refusalText, useLoad, useSending } from '@/components/request';
import { RequestState } from '@/components/request-state';
import { StateEmpty } from '@/components/states';
import { formatDay, formatKg } from '@/core/i18n/format';
import { maskDate, parseDate, parseKg, todayInBrasilia } from '@/core/i18n/input';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, type } from '@/core/theme';

type Mark = components['schemas']['AthleteMark'];
type PutMark = components['schemas']['PutMarkRequest'];
type ExercisesPage = components['schemas']['ExercisesPage'];

const ME = { athleteId: 'me' };
const SOURCES = [{ value: 'tested', label: messages.marks.sources.tested }, { value: 'estimated', label: messages.marks.sources.estimated }] as const;

interface MarksScreenProps {
  client: ApiClient;
  /** Lê o usuário de novo. Com termo pendente, o aplicativo leva à tela de termos. */
  onConsent: () => void;
}

export function MarksScreen({ client, onConsent }: MarksScreenProps) {
  const load = useCallback(() => call(client.GET('/v1/athletes/{athleteId}/marks', { params: { path: ME } }), 200), [client]);
  const { state, reload } = useLoad(load);
  const [adding, setAdding] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  if (state.status !== 'ready') {
    return <RequestState state={state} offlineHelp={messages.marks.offline} onRetry={reload} onConsent={onConsent} />;
  }
  const { marks } = state.data;
  if (adding) {
    return (
      <MarkForm
        client={client}
        onCancel={() => setAdding(false)}
        onSaved={({ exerciseNamePt }) => {
          setAdding(false);
          setSaved(messages.marks.saved(exerciseNamePt));
          void reload();
        }}
      />
    );
  }
  return (
    <Page>
      {saved ? <Notice>{saved}</Notice> : null}
      <Button
        label={messages.marks.add}
        onPress={() => {
          setSaved(null);
          setAdding(true);
        }}
      />
      {marks.length === 0 ? <StateEmpty title={messages.marks.empty} /> : <Paragraph>{messages.marks.intro}</Paragraph>}
      <View role="list">
        {marks.map((mark) => (
          <GlassCard role="listitem" key={mark.exerciseId} style={styles.mark}>
            <Text style={styles.name}>{mark.exerciseNamePt}</Text>
            <Text style={type.load}>{formatKg(mark.oneRmKg)}</Text>
            <Text style={styles.detail}>{messages.marks.measured(formatDay(mark.measuredOn), messages.marks.sources[mark.source])}</Text>
          </GlassCard>
        ))}
      </View>
    </Page>
  );
}

type Errors = Partial<Record<'exercise' | 'kg' | 'date' | 'form', string>>;
/** A mesma chamada que a API recusou, à espera da confirmação. */
interface Unusual {
  exerciseId: string;
  body: PutMark;
  previousKg: number | null;
}

function MarkForm({ client, onSaved, onCancel }: { client: ApiClient; onSaved: (mark: Mark) => void; onCancel: () => void }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<ExercisesPage | null>(null);
  const [exerciseId, setExerciseId] = useState<string | null>(null);
  const [kgText, setKgText] = useState('');
  const [dateText, setDateText] = useState(() => formatDay(todayInBrasilia()));
  const [source, setSource] = useState<PutMark['source']>('tested');
  const [errors, setErrors] = useState<Errors>({});
  const [unusual, setUnusual] = useState<Unusual | null>(null);
  const searching = useSending();
  const { sending, slow, run } = useSending();

  const search = () => searching.run(async () => {
    setErrors({});
    setFound(null);
    setExerciseId(null);
    const q = query.trim();
    const answer = await call(client.GET('/v1/catalog/exercises', { params: { query: { kind: 'strength', limit: 20, ...(q ? { q } : {}) } } }), 200);
    if (answer.ok) setFound(answer.data);
    else setErrors({ exercise: refusalText(answer.refusal, messages.marks.searchFailed) });
  });

  async function send(id: string, body: PutMark) {
    const answer = await call(client.PUT('/v1/athletes/{athleteId}/marks/{exerciseId}', { params: { path: { ...ME, exerciseId: id } }, body }), 200);
    if (answer.ok) return onSaved(answer.data);
    const { refusal } = answer;
    const { reason, previousKg } = refusal.details;
    if (refusal.code === 'MARK_CONFIRM_REQUIRED') {
      return setUnusual({ exerciseId: id, body, previousKg: typeof previousKg === 'number' ? previousKg : null });
    }
    setUnusual(null);
    if (refusal.code === 'MARK_EXERCISE_INVALID') {
      const texts: Partial<Record<string, string>> = messages.marks.exerciseInvalid;
      return setErrors({ exercise: texts[String(reason)] ?? messages.marks.exerciseInvalid.not_strength });
    }
    if (refusal.status === 400) return setErrors({ kg: messages.marks.kgRefused }); // os outros campos já saem daqui no formato do contrato
    if (refusal.status === 422 && body.measuredOn > todayInBrasilia()) return setErrors({ date: messages.dates.future });
    setErrors({ form: refusalText(refusal, messages.marks.notSaved) });
  }

  const submit = () => run(async () => {
    const oneRmKg = parseKg(kgText);
    const measuredOn = parseDate(dateText);
    setErrors({
      exercise: exerciseId ? undefined : messages.marks.exerciseRequired,
      kg: oneRmKg === null ? messages.marks.kgInvalid : undefined,
      date: measuredOn ? undefined : messages.dates.invalid,
    });
    if (exerciseId && oneRmKg !== null && measuredOn) await send(exerciseId, { oneRmKg, measuredOn, source });
  });

  if (unusual) {
    return (
      <Page title={messages.marks.add}>
        <Alert>{messages.marks.confirm}</Alert>
        <Paragraph>{formatKg(unusual.body.oneRmKg)}</Paragraph>
        {unusual.previousKg === null ? null : <Paragraph>{messages.marks.previous(formatKg(unusual.previousKg))}</Paragraph>}
        <SlowNotice slow={slow} />
        <Button
          label={messages.marks.confirmYes} busyLabel={messages.marks.saving} busy={sending}
          onPress={() => void run(() => send(unusual.exerciseId, { ...unusual.body, confirmUnusual: true }))}
        />
        <Button variant="secondary" label={messages.marks.confirmNo} busy={sending} onPress={() => setUnusual(null)} />
      </Page>
    );
  }
  return (
    <Page title={messages.marks.add}>
      <Field
        label={messages.marks.search} help={messages.marks.searchHelp} value={query} onChangeText={setQuery} onSubmitEditing={() => void search()}
        maxLength={80} error={errors.exercise}
      />
      <Button variant="secondary" label={messages.marks.searchButton} busyLabel={messages.marks.searching} busy={searching.sending} onPress={() => void search()} />
      <SlowNotice slow={searching.slow} />
      {found?.items.length === 0 ? <Notice>{messages.marks.noResults}</Notice> : null}
      {found && found.items.length > 0 ? (
        <Choice
          label={messages.marks.results} options={found.items.map(({ id, namePt }) => ({ value: id, label: namePt }))}
          value={exerciseId} onChange={setExerciseId}
        />
      ) : null}
      {found?.nextCursor ? <Paragraph>{messages.marks.moreResults}</Paragraph> : null}
      <Field
        label={messages.marks.kg} help={messages.marks.kgHelp} value={kgText} onChangeText={setKgText}
        keyboardType="decimal-pad" autoComplete="off" maxLength={10} error={errors.kg}
      />
      <Field
        label={messages.marks.date} help={messages.dates.format} value={dateText} onChangeText={(text) => setDateText(maskDate(text))}
        keyboardType="number-pad" autoComplete="off" error={errors.date}
      />
      <Choice label={messages.marks.source} options={SOURCES} value={source} onChange={setSource} />
      <Alert>{errors.form}</Alert>
      <SlowNotice slow={slow} />
      <Button label={messages.marks.save} busyLabel={messages.marks.saving} busy={sending} onPress={() => void submit()} />
      <Button variant="link" label={messages.marks.cancel} busy={sending} onPress={onCancel} />
    </Page>
  );
}

const styles = StyleSheet.create({
  mark: { gap: 2, marginBottom: 10 },
  name: { fontSize: 15, fontFamily: theme.font.semi, color: theme.text },
  detail: { fontFamily: theme.font.body, fontSize: 14, color: theme.textMuted },
});

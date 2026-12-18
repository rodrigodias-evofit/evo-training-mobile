import { useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Button } from '@/components/button';
import { Choice, Field, PrivateField } from '@/components/fields';
import { Alert, Notice, Page, Section } from '@/components/page';
import { StateEmpty, StateForbidden, StateLoading } from '@/components/states';
import { formatDay } from '@/core/i18n/format';
import { maskDate } from '@/core/i18n/input';
import { messages } from '@/core/i18n/messages.pt-BR';
import { preparePhoto, PhotoTooLargeError } from '@/core/media/photo-processor';
import type { PhotoProcessor, PhotoSource, ProcessedPhoto } from '@/core/media/photo-source';
import type { PhotoApi, PhotoFailure } from '@/core/media/photo-upload';
import { useSync } from '@/core/sync/sync-provider';
import { theme } from '@/core/theme';
import { MealConsentGate } from './consent-gate';
import { useLocalMeals } from './day-summary';
import { createMealRecorder, DESCRIPTION_MAX, parseMealForm, type MealForm as FormValues, type MealFormErrors } from './meal-recorder';
import { dayOf, MEAL_KINDS, mealsAllowed, timeOf, timezoneOf, type LocalMeal, type MealKind } from './meal-store';

const t = messages.meals;

export interface PhotoDeps {
  photos: PhotoApi;
  source: PhotoSource;
  processor: PhotoProcessor;
}

type PhotoState =
  | { kind: 'none' }
  | { kind: 'existing'; photoId: string }
  | { kind: 'picked'; photo: ProcessedPhoto }
  | { kind: 'uploaded'; photoId: string; photo: ProcessedPhoto };

const failureText: Partial<Record<PhotoFailure, string>> = {
  too_large: t.photoTooLarge, type: t.photoType, rate: t.photoRate, consent: t.consentHeld, offline: messages.state.offline, limit: t.photoLimit,
};

/** Foto da refeição aberta pelo link de 300 s (rota 89). Sem internet, só o aviso. */
export function MealPhoto({ photoId, photos, online }: { photoId: string; photos: PhotoApi; online: boolean }) {
  const [state, setState] = useState<{ status: 'loading' } | { status: 'ready'; url: string } | { status: 'failed' }>({ status: 'loading' });
  useEffect(() => {
    if (!online) return;
    let alive = true;
    void photos.link(photoId).then((answer) => {
      if (alive) setState(answer.ok ? { status: 'ready', url: answer.url } : { status: 'failed' });
    }, () => alive && setState({ status: 'failed' }));
    return () => void (alive = false);
  }, [photoId, photos, online]);
  if (!online) return <Notice>{t.photoOffline}</Notice>;
  if (state.status === 'failed') return <Notice>{t.photoUnavailable}</Notice>;
  if (state.status === 'loading') return <Notice>{messages.state.loading}</Notice>;
  return <Image role="img" accessibilityLabel={t.photoAlt} source={{ uri: state.url }} style={styles.photo} resizeMode="contain" />;
}

function initialForm(meal: LocalMeal | null, tz: string, now: number): FormValues {
  const at = meal?.eatenAt ?? new Date(now).toISOString();
  const text = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n).replace('.', ','));
  return {
    date: formatDay(dayOf(at, tz)), time: timeOf(at, tz), kind: meal?.kind ?? null, description: meal?.description ?? '',
    kcal: text(meal?.kcal), protein: text(meal?.proteinG), carbs: text(meal?.carbsG), fat: text(meal?.fatG),
  };
}

interface MealFormProps {
  meal: LocalMeal | null;
  deps: PhotoDeps;
  isAthlete: boolean;
  /** A refeição foi guardada ou apagada. */
  onDone: () => void;
  onConsent: () => void;
  now?: () => number;
}

/**
 * Nova refeição e edição. Salvar grava no aparelho e na fila (funciona sem internet).
 * A foto precisa de internet: ela é reduzida no aparelho, enviada pela rota 88 e só então a refeição leva o `photoId`.
 * Se o envio da foto falha, o formulário continua preenchido, com "Tentar de novo" e "Salvar sem foto".
 * No teto de fotos (`limit`), "Tentar de novo" some: o mesmo envio falharia de novo até o aluno apagar uma foto.
 */
export function MealFormScreen({ meal, deps, isAthlete, onDone, onConsent, now = Date.now }: MealFormProps) {
  const sync = useSync();
  const tz = timezoneOf(sync?.pack ?? null);
  const [form, setForm] = useState<FormValues>(() => initialForm(meal, tz, now()));
  const [errors, setErrors] = useState<MealFormErrors>({});
  const [photo, setPhoto] = useState<PhotoState>(meal?.photoId ? { kind: 'existing', photoId: meal.photoId } : { kind: 'none' });
  const [status, setStatus] = useState<'idle' | 'photo' | 'saving' | 'failed'>('idle');
  const [failure, setFailure] = useState<string | null>(null);
  const [retryable, setRetryable] = useState(true);
  const [asking, setAsking] = useState(false);
  const record = sync?.record;
  const pack = sync?.pack ?? null;
  const recorder = useMemo(() => (record ? createMealRecorder({ engine: { record }, pack: () => pack }) : null), [record, pack]);
  const localUri = photo.kind === 'picked' || photo.kind === 'uploaded' ? photo.photo.uri : null;
  const { processor } = deps;
  // O JPEG reduzido sai do cache quando sai da tela: troca de foto, "Remover foto" ou saída do formulário sem salvar.
  useEffect(() => (localUri ? () => void processor.discard(localUri) : undefined), [localUri, processor]);

  if (!isAthlete) return <StateForbidden />;
  if (!sync || !recorder) return <StateLoading />;
  if (!mealsAllowed(sync.pack)) return <MealConsentGate state={sync.pack?.consents.health_diary ?? null} onActivate={onConsent} />;
  const online = sync.online;
  const set = (key: keyof FormValues) => (value: string) => setForm((f) => ({ ...f, [key]: key === 'date' ? maskDate(value) : value }));

  async function pick(from: 'camera' | 'library') {
    setFailure(null);
    setStatus('photo');
    try {
      const picked = await preparePhoto(deps, from);
      if (picked) setPhoto({ kind: 'picked', photo: picked });
      setStatus('idle');
    } catch (error) {
      setFailure(error instanceof PhotoTooLargeError ? t.photoTooLarge : messages.state.error);
      setStatus('idle');
    }
  }

  async function store(photoId: string | null) {
    const parsed = parseMealForm(form, tz, photoId);
    if (!parsed.ok) return void setErrors(parsed.errors);
    const result = await recorder!.save(meal?.id ?? null, parsed.data);
    if (!result.stored) return;
    // Refeição guardada, com ou sem a foto: o arquivo local não serve mais.
    if (localUri) await processor.discard(localUri);
    onDone();
  }

  async function save(withPhoto = true) {
    const check = parseMealForm(form, tz, null);
    setErrors(check.ok ? {} : check.errors);
    if (!check.ok) return;
    setFailure(null);
    setStatus('saving');
    try {
      if (!withPhoto) return await store(null);
      if (photo.kind === 'picked') {
        const answer = await deps.photos.upload(photo.photo);
        if (!answer.ok) {
          setFailure(failureText[answer.reason] ?? null);
          setRetryable(answer.reason !== 'limit');
          return setStatus('failed');
        }
        setPhoto({ kind: 'uploaded', photoId: answer.photo.id, photo: photo.photo });
        return await store(answer.photo.id);
      }
      return await store(photo.kind === 'none' ? null : photo.photoId);
    } catch {
      setFailure(messages.state.error);
      setRetryable(true);
      setStatus('failed');
    } finally {
      setStatus((s) => (s === 'saving' ? 'idle' : s));
    }
  }

  async function remove() {
    if (!meal) return;
    const result = await recorder!.remove(meal);
    if (result.stored) onDone();
  }

  const busy = status === 'saving' || status === 'photo';
  const kinds = MEAL_KINDS.map((value) => ({ value, label: t.kinds[value] ?? value }));
  const e = t.errors;
  return (
    <Page title={meal ? t.editTitle : t.newTitle}>
      {!online ? <Notice>{t.offline}</Notice> : null}
      <Field label={t.fields.date} value={form.date} onChangeText={set('date')} keyboardType="number-pad" maxLength={10} error={errors.date ? e.date : null} />
      <Field label={t.fields.time} value={form.time} onChangeText={set('time')} keyboardType="numbers-and-punctuation" maxLength={5} error={errors.time ? e.time : null} />
      <Choice label={t.fields.kind} options={kinds} value={form.kind} onChange={(kind: MealKind) => setForm((f) => ({ ...f, kind }))} error={errors.kind ? e.kind : null} />
      <PrivateField label={t.fields.description} help={t.fields.descriptionHelp} value={form.description} onChangeText={set('description')} multiline
        maxLength={DESCRIPTION_MAX + 1} error={errors.description ? e.description : null} />
      <Field label={t.fields.kcal} value={form.kcal} onChangeText={set('kcal')} keyboardType="number-pad" maxLength={6} error={errors.kcal ? e.kcal : null} />
      <Field label={t.fields.protein} value={form.protein} onChangeText={set('protein')} keyboardType="decimal-pad" maxLength={6} error={errors.protein ? e.grams : null} />
      <Field label={t.fields.carbs} value={form.carbs} onChangeText={set('carbs')} keyboardType="decimal-pad" maxLength={6} error={errors.carbs ? e.grams : null} />
      <Field label={t.fields.fat} value={form.fat} onChangeText={set('fat')} keyboardType="decimal-pad" maxLength={6} error={errors.fat ? e.grams : null} />

      <Section title={t.photoTitle}>
        {photo.kind === 'existing' ? <MealPhoto photoId={photo.photoId} photos={deps.photos} online={online} /> : null}
        {photo.kind === 'picked' || photo.kind === 'uploaded' ? (
          <>
            <Image role="img" accessibilityLabel={t.photoAlt} source={{ uri: photo.photo.uri }} style={styles.photo} resizeMode="contain" />
            <Notice>{t.photoReady}</Notice>
          </>
        ) : null}
        {!online ? <Notice>{t.photoNeedsInternet}</Notice> : null}
        <View style={styles.row}>
          <Button variant="secondary" label={t.camera} disabled={!online || busy} onPress={() => void pick('camera')} />
          <Button variant="secondary" label={t.library} disabled={!online || busy} onPress={() => void pick('library')} />
          {photo.kind !== 'none' ? <Button variant="link" label={t.photoRemove} disabled={busy} onPress={() => setPhoto({ kind: 'none' })} /> : null}
        </View>
      </Section>

      {status === 'failed' ? (
        <View role="alert" style={styles.box}>
          <Notice>{t.photoFailed}</Notice>
          {failure ? <Notice>{failure}</Notice> : null}
          {retryable ? <Button label={t.photoRetry} onPress={() => void save()} /> : null}
          <Button variant={retryable ? 'secondary' : 'primary'} label={t.photoSkip} onPress={() => void save(false)} />
        </View>
      ) : (
        <>
          <Alert>{failure}</Alert>
          <Button label={t.save} busy={busy} busyLabel={status === 'saving' && photo.kind === 'picked' ? t.photoSending : t.saving} onPress={() => void save()} />
        </>
      )}

      {meal ? (
        asking ? (
          <View role="alert" style={styles.box}>
            <Notice>{t.removeQuestion}</Notice>
            <Button label={t.removeConfirm} onPress={() => void remove()} />
            <Button variant="secondary" label={t.keep} onPress={() => setAsking(false)} />
          </View>
        ) : (
          <Button variant="secondary" label={t.remove} onPress={() => setAsking(true)} />
        )
      ) : null}
    </Page>
  );
}

/** Tela de uma refeição guardada no aparelho. Refeição que não existe mais: aviso e volta. */
export function MealEditScreen({ mealId, onBack, ...rest }: Omit<MealFormProps, 'meal'> & { mealId: string; onBack: () => void }) {
  const sync = useSync();
  const { state } = useLocalMeals(sync);
  if (!rest.isAthlete) return <StateForbidden />;
  if (!sync) return <StateLoading />;
  if (!mealsAllowed(sync.pack)) return <MealConsentGate state={sync.pack?.consents.health_diary ?? null} onActivate={rest.onConsent} />;
  if (state.status === 'loading') return <StateLoading />;
  const meal = state.status === 'ready' ? state.meals.find(({ id }) => id === mealId) ?? null : null;
  if (!meal) return <StateEmpty title={t.notFound} action={{ label: t.back, onPress: onBack }} />;
  return (
    <View style={styles.full}>
      {state.status === 'ready' && state.attention.photoDropped.has(meal.id) ? <Notice>{t.photoDropped}</Notice> : null}
      <MealFormScreen key={`${meal.id}:${meal.rev}`} meal={meal} {...rest} />
    </View>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: theme.background },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  box: { gap: 8, padding: 12, borderWidth: 1, borderColor: theme.border, borderRadius: 4 },
  photo: { width: '100%', aspectRatio: 4 / 3, backgroundColor: theme.background },
});

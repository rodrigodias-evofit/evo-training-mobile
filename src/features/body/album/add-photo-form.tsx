import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Button } from '@/components/button';
import { Choice, Field } from '@/components/fields';
import { Alert, Notice, Page, Section } from '@/components/page';
import { StateLoading } from '@/components/states';
import { formatDay } from '@/core/i18n/format';
import { maskDate, parseDate } from '@/core/i18n/input';
import { messages } from '@/core/i18n/messages.pt-BR';
import { preparePhoto, PhotoTooLargeError } from '@/core/media/photo-processor';
import type { PhotoProcessor, PhotoSource, ProcessedPhoto } from '@/core/media/photo-source';
import type { PhotoApi } from '@/core/media/photo-upload';
import { theme } from '@/core/theme';
import { FIRST_DAY } from '../measurements/measurement-parse';
import { dayOf, timezoneOf } from '../measurements/measurement-store';
import { ANGLES, uploadAlbumPhoto, type Angle } from './album-api';
import { useAlbumGate, type GateProps } from './album-gate';
import { albumPhotoOf } from './album-store';

const t = messages.album;

export interface AlbumPhotoDeps {
  photos: PhotoApi;
  source: PhotoSource;
  processor: PhotoProcessor;
}

type FieldError = 'angle' | 'date' | 'future' | 'tooOld' | 'photo';
interface Errors { angle?: FieldError; date?: FieldError; photo?: FieldError }

/** Confere o formulário. `today` é o dia de hoje no fuso da equipe (AAAA-MM-DD). A data nunca passa de hoje. */
export function parseAddForm(form: { angle: Angle | null; date: string; photo: ProcessedPhoto | null }, today: string):
  { ok: true; angle: Angle; takenOn: string; photo: ProcessedPhoto } | { ok: false; errors: Errors } {
  const errors: Errors = {};
  if (!form.angle) errors.angle = 'angle';
  const day = parseDate(form.date.trim());
  if (!day) errors.date = 'date';
  else if (day < FIRST_DAY) errors.date = 'tooOld';
  else if (day > today) errors.date = 'future';
  if (!form.photo) errors.photo = 'photo';
  if (!form.angle || !day || !form.photo || Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, angle: form.angle, takenOn: day, photo: form.photo };
}

interface AddProps extends GateProps {
  deps: AlbumPhotoDeps;
  /** A foto foi guardada no álbum. */
  onDone: () => void;
  now?: () => number;
}

/**
 * Adicionar foto: ângulo, data (hoje por padrão) e a foto da câmera ou da galeria.
 * A foto passa pelo `PhotoProcessor` (lado maior 1600 px, JPEG, sem EXIF) antes de sair do aparelho. Enviar exige internet.
 * Se o envio falha, o formulário continua preenchido.
 * No teto de fotos (`limit`), o botão de envio fica desligado: o mesmo envio falharia de novo até o aluno apagar uma foto.
 */
export function AddPhotoScreen({ deps, onDone, now = Date.now, ...gateProps }: AddProps) {
  const { gate, sync, album } = useAlbumGate(gateProps);
  const today = dayOf(now(), timezoneOf(sync?.pack ?? null));
  const [angle, setAngle] = useState<Angle | null>(null);
  const [date, setDate] = useState(() => formatDay(today));
  const [photo, setPhoto] = useState<ProcessedPhoto | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState<'idle' | 'photo' | 'sending' | 'failed'>('idle');
  const [failure, setFailure] = useState<string | null>(null);
  const [limited, setLimited] = useState(false);
  const localUri = photo?.uri ?? null;
  const { processor } = deps;
  // O JPEG reduzido sai do cache quando sai da tela: troca de foto ou saída do formulário sem enviar.
  useEffect(() => (localUri ? () => void processor.discard(localUri) : undefined), [localUri, processor]);
  if (gate || !sync || !album) return gate ?? <StateLoading />;
  const online = sync.online;
  const busy = status === 'photo' || status === 'sending';

  async function pick(from: 'camera' | 'library') {
    setFailure(null);
    setStatus('photo');
    try {
      const picked = await preparePhoto(deps, from);
      if (picked) {
        setPhoto(picked);
        setErrors((before) => ({ ...before, photo: undefined }));
      }
      setStatus('idle');
    } catch (error) {
      setFailure(error instanceof PhotoTooLargeError ? t.failure.too_large! : messages.state.error);
      setStatus('idle');
    }
  }

  async function send() {
    const parsed = parseAddForm({ angle, date, photo }, today);
    if (!parsed.ok) return void setErrors(parsed.errors);
    setErrors({});
    setFailure(null);
    setStatus('sending');
    try {
      const answer = await uploadAlbumPhoto(deps.photos, parsed.photo, { angle: parsed.angle, takenOn: parsed.takenOn });
      const added = answer.ok ? albumPhotoOf(answer.photo) : null;
      if (!added) {
        const reason = answer.ok ? 'error' : answer.reason;
        if (reason === 'consent') void sync?.refresh();
        setLimited(reason === 'limit');
        setFailure(t.failure[reason] ?? messages.state.error);
        return setStatus('failed');
      }
      await album!.added(added);
      // A foto foi enviada: o arquivo local não serve mais.
      await processor.discard(parsed.photo.uri);
      setStatus('idle');
      onDone();
    } catch {
      setFailure(messages.state.error);
      setStatus('failed');
    }
  }

  const e = t.errors;
  const angles = ANGLES.map((value) => ({ value, label: t.angles[value] ?? value }));
  return (
    <Page title={t.addTitle}>
      {!online ? <Notice>{t.sendNeedsInternet}</Notice> : null}
      <Choice label={t.fields.angle} options={angles} value={angle} onChange={setAngle} error={errors.angle ? e.angle : null} />
      <Field label={t.fields.date} value={date} onChangeText={(text) => setDate(maskDate(text))} keyboardType="number-pad" maxLength={10}
        error={errors.date ? e[errors.date] : null} />
      <Section title={t.photoTitle}>
        {photo ? (
          <>
            <Image role="img" accessibilityLabel={t.previewAlt} source={{ uri: photo.uri }} style={styles.photo} resizeMode="contain" />
            <Notice>{t.photoReady}</Notice>
          </>
        ) : null}
        <View style={styles.row}>
          <Button variant="secondary" label={t.camera} disabled={!online || busy} onPress={() => void pick('camera')} />
          <Button variant="secondary" label={t.library} disabled={!online || busy} onPress={() => void pick('library')} />
        </View>
        <Alert>{errors.photo ? e.photo : null}</Alert>
      </Section>
      {status === 'failed' ? <View role="alert"><Notice>{t.failed}</Notice></View> : null}
      <Alert>{failure}</Alert>
      <Button label={status === 'failed' && !limited ? t.retry : t.send} busy={busy} busyLabel={status === 'sending' ? t.sending : undefined}
        disabled={!online || limited} onPress={() => void send()} />
    </Page>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  photo: { width: '100%', aspectRatio: 3 / 4, backgroundColor: theme.background },
});

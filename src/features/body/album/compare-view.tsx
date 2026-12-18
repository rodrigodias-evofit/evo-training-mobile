import { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Choice } from '@/components/fields';
import { Alert, Notice, Page, Section } from '@/components/page';
import { StateEmpty, StateLoading } from '@/components/states';
import { formatDay, formatDecimal } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import type { LinkAnswer, PhotoApi } from '@/core/media/photo-upload';
import { theme } from '@/core/theme';
import { METRICS, unitOf, type MeasurementDto } from '../measurements/series';
import { compareAlbumPhotos, loadImage, type AlbumPhoto, type CompareResult, type CompareSide, type ImageAnswer } from './album-api';
import { useAlbumGate, type GateProps } from './album-gate';
import { comparableAngles, pairsFor, sortAlbum } from './album-store';
import { DeleteDialog } from './delete-dialog';
import { altOf } from './photo-grid';

const t = messages.album;
type ImageState = { status: 'loading' } | { status: 'ready'; uri: string } | { status: 'failed'; reason: Exclude<ImageAnswer, { ok: true }>['reason'] };

/**
 * Imagem de uma foto do álbum. Cada abertura pede um link novo (rota 89) e lê os bytes da rota 90 para a memória da tela.
 * Link vencido (410) pede outro link uma vez. Nada é gravado em arquivo, galeria ou cache do aparelho.
 */
export function AlbumImage({ photo, getLink, firstUrl, online }: {
  photo: Pick<AlbumPhoto, 'angle' | 'takenOn'>;
  getLink: () => Promise<LinkAnswer>;
  /** Link que já veio na resposta (rota 94). Sem ele, a tela pede o link à rota 89. */
  firstUrl?: string;
  online: boolean;
}) {
  const [state, setState] = useState<ImageState>({ status: 'loading' });
  useEffect(() => {
    if (!online) return;
    let alive = true;
    const linkThenLoad = async (): Promise<ImageAnswer> => {
      const link = await getLink();
      return link.ok ? loadImage(link.url) : { ok: false, reason: link.reason };
    };
    void (async () => {
      let answer = firstUrl ? await loadImage(firstUrl) : await linkThenLoad();
      if (!answer.ok && answer.reason === 'expired') answer = await linkThenLoad(); // uma vez só
      if (alive) setState(answer.ok ? { status: 'ready', uri: answer.uri } : { status: 'failed', reason: answer.reason });
    })().catch(() => alive && setState({ status: 'failed', reason: 'error' }));
    return () => void (alive = false);
    // O link é pedido uma vez por abertura: `getLink` e `firstUrl` não mudam enquanto a tela está aberta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);
  if (!online) return <Notice>{t.photoOffline}</Notice>;
  if (state.status === 'loading') return <Notice>{t.photoLoading}</Notice>;
  if (state.status === 'failed') return <Notice>{state.reason === 'gone' ? t.photoGone : t.photoUnavailable}</Notice>;
  return <Image role="img" accessibilityLabel={altOf(photo)} source={{ uri: state.uri, cache: 'reload' }} style={styles.photo} resizeMode="contain" />;
}

interface PhotoProps extends GateProps {
  photoId: string;
  photos: PhotoApi;
  onBack: () => void;
}

/** Uma foto do álbum, com "Apagar esta foto". Apagar volta para a lista, que já não mostra a foto. */
export function PhotoScreen({ photoId, photos, onBack, ...gateProps }: PhotoProps) {
  const { gate, sync, album } = useAlbumGate(gateProps);
  const [asking, setAsking] = useState(false);
  if (gate || !sync || !album) return gate ?? <StateLoading />;
  if (album.local.status === 'loading') return <StateLoading />;
  const photo = album.local.status === 'ready' ? album.local.items.find((item) => item.photoId === photoId) ?? null : null;
  // Aparelho novo: a foto ainda pode chegar pela rota 93.
  if (!photo && (album.remote === 'idle' || album.remote === 'loading')) return <StateLoading />;
  if (!photo) return <StateEmpty title={t.photoGone} action={{ label: t.back, onPress: onBack }} />;
  const online = sync.online && album.remote !== 'offline';
  return (
    <Page title={altOf(photo)}>
      <AlbumImage key={photo.photoId} photo={photo} getLink={() => photos.link(photo.photoId)} online={online} />
      {asking ? (
        <DeleteDialog count={1} onCancel={() => setAsking(false)} onConfirm={() => {
          void album.remove([photo.photoId]);
          onBack(); // a foto já saiu da lista; se a rota 95 falhar, ela volta com o aviso
        }} />
      ) : (
        <>
          {!online ? <Notice>{t.removeNeedsInternet}</Notice> : null}
          <Button variant="secondary" label={t.removeThis} disabled={!online} onPress={() => setAsking(true)} />
        </>
      )}
      <Button variant="link" label={t.back} onPress={onBack} />
    </Page>
  );
}

/** "Peso 78,1 kg", "Cintura 81,0 cm"… da medida do dia; sem medida, "Sem medidas nesta data." */
function Measurements({ m }: { m: MeasurementDto | null }) {
  if (!m) return <Text style={styles.small}>{t.noMeasurements}</Text>;
  const values = METRICS.filter((key) => m[key] !== null).map((key) => `${messages.measurements.metrics[key]} ${formatDecimal(m[key]!)} ${unitOf(key)}`);
  return (
    <View role="list" accessibilityLabel={t.measurementsLabel}>
      {values.map((value) => <Text role="listitem" key={value} style={styles.small}>{value}</Text>)}
    </View>
  );
}

function Side({ side, photos, online }: { side: CompareSide & { url: string }; photos: PhotoApi; online: boolean }) {
  return (
    <View style={styles.side}>
      <Text role="heading" style={styles.sideTitle}>{t.side(formatDay(side.takenOn))}</Text>
      <AlbumImage key={side.url} photo={side} firstUrl={side.url} getLink={() => photos.link(side.photoId)} online={online} />
      <Measurements m={side.measurements} />
    </View>
  );
}

const optionOf = (photo: AlbumPhoto) => ({ value: photo.photoId, label: `${t.angles[photo.angle] ?? photo.angle}, ${formatDay(photo.takenOn)}` });

interface CompareProps extends GateProps {
  photos: PhotoApi;
  baseUrl: string;
}

/**
 * Comparação lado a lado (rota 94). A segunda escolha só mostra fotos do mesmo ângulo da primeira.
 * Cada lado mostra a data, a foto e as medidas da data, quando há.
 */
export function CompareScreen({ photos, baseUrl, ...gateProps }: CompareProps) {
  const { gate, sync, album } = useAlbumGate(gateProps);
  const [first, setFirst] = useState<string | null>(null);
  const [second, setSecond] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [result, setResult] = useState<CompareResult | null>(null);
  if (gate || !sync || !album) return gate ?? <StateLoading />;
  if (album.local.status !== 'ready') return <StateLoading />;
  const online = sync.online && album.remote !== 'offline';
  const angles = comparableAngles(album.local.items);
  const candidates = sortAlbum(album.local.items).filter(({ angle }) => angles.has(angle));
  if (candidates.length === 0) return <StateEmpty title={t.compareNeedsTwo} />;
  const firstPhoto = candidates.find(({ photoId }) => photoId === first) ?? null;
  const pairs = firstPhoto ? pairsFor(candidates, firstPhoto) : [];

  if (result) {
    return (
      <Page title={t.compareTitle}>
        <View style={styles.sides}>
          <Side side={result.a} photos={photos} online={online} />
          <Side side={result.b} photos={photos} online={online} />
        </View>
        <Button variant="secondary" label={t.compareAgain} onPress={() => setResult(null)} />
      </Page>
    );
  }

  async function compare() {
    if (!first || !second) return;
    setBusy(true);
    setFailure(null);
    const answer = await compareAlbumPhotos(album!.client, baseUrl, first, second);
    setBusy(false);
    if (answer.ok) return setResult(answer.result);
    if (answer.reason === 'gone') album!.reload();
    if (answer.reason === 'consent') void sync?.refresh();
    const text = { invalid: t.compareInvalid, gone: t.compareGone, offline: messages.state.offline } as Record<string, string>;
    setFailure(text[answer.reason] ?? messages.state.error);
  }

  return (
    <Page title={t.compareTitle}>
      {!online ? <Notice>{t.needsInternet}</Notice> : null}
      <Choice label={t.compareFirst} options={candidates.map(optionOf)} value={first} onChange={(value: string) => {
        setFirst(value);
        setSecond(null);
      }} />
      {firstPhoto ? (
        <Section title={t.compareSecond}>
          {pairs.length > 0 ? <Choice label={t.compareSecond} options={pairs.map(optionOf)} value={second} onChange={setSecond} /> : <Notice>{t.compareNoPair}</Notice>}
        </Section>
      ) : null}
      <Alert>{failure}</Alert>
      <Button label={t.compareGo} busy={busy} busyLabel={t.comparing} disabled={!first || !second || !online} onPress={() => void compare()} />
    </Page>
  );
}

const styles = StyleSheet.create({
  photo: { width: '100%', aspectRatio: 3 / 4, backgroundColor: theme.background },
  sides: { flexDirection: 'row', gap: 8 },
  side: { flex: 1, minWidth: 0, gap: 8 },
  sideTitle: { fontSize: 15, fontFamily: theme.font.semi, color: theme.text },
  small: { fontFamily: theme.font.body, fontSize: 14, lineHeight: 20, color: theme.text },
});

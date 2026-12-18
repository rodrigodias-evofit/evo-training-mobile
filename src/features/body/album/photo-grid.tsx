import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Alert, LinkRow, Notice, Page, Paragraph, Section, StatePage } from '@/components/page';
import { StateEmpty, StateError, StateLoading, StateOffline } from '@/components/states';
import { formatDay } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme, TOUCH_TARGET } from '@/core/theme';
import type { AlbumPhoto } from './album-api';
import { useAlbumGate, type GateProps } from './album-gate';
import { comparableAngles, groupByDate } from './album-store';
import { DeleteDialog } from './delete-dialog';

const t = messages.album;

/** "frente", "lado" ou "costas", para os rótulos lidos. */
export const angleWord = (photo: Pick<AlbumPhoto, 'angle'>) => t.anglesLower[photo.angle] ?? photo.angle;
/** Texto alternativo da foto: "Foto de frente de 10/01/2027". */
export const altOf = (photo: Pick<AlbumPhoto, 'angle' | 'takenOn'>) => t.alt(angleWord(photo), formatDay(photo.takenOn));

/** Uma foto da lista: o ângulo escrito, sem a imagem. A imagem só abre na tela da foto, pelo link de 300 s. */
function Tile({ photo, selecting, selected, onPress }: { photo: AlbumPhoto; selecting: boolean; selected: boolean; onPress: () => void }) {
  const day = formatDay(photo.takenOn);
  const name = t.angles[photo.angle] ?? photo.angle;
  return selecting ? (
    <Pressable role="checkbox" aria-checked={selected} accessibilityLabel={t.selectLabel(angleWord(photo), day)} onPress={onPress} style={[styles.tile, selected && styles.tileOn]}>
      <View style={[styles.box, selected && styles.boxOn]}>{selected ? <Text style={styles.mark}>✓</Text> : null}</View>
      <Text style={styles.tileText}>{name}</Text>
    </Pressable>
  ) : (
    <Pressable role="link" accessibilityLabel={t.openLabel(angleWord(photo), day)} onPress={onPress} style={styles.tile}>
      <Text style={styles.tileText}>{name}</Text>
    </Pressable>
  );
}

/** Fotos agrupadas por data, da mais nova para a mais antiga. */
export function PhotoGrid({ items, selecting = false, selected = new Set<string>(), onPress }: {
  items: readonly AlbumPhoto[];
  selecting?: boolean;
  selected?: ReadonlySet<string>;
  onPress: (photo: AlbumPhoto) => void;
}) {
  return (
    <View role="list" style={styles.groups}>
      {groupByDate(items).map((group) => (
        <View role="listitem" key={group.date} style={styles.group}>
          <Text role="heading" style={styles.date}>{formatDay(group.date)}</Text>
          <View style={styles.tiles}>
            {group.items.map((photo) => (
              <Tile key={photo.photoId} photo={photo} selecting={selecting} selected={selected.has(photo.photoId)} onPress={() => onPress(photo)} />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

interface AlbumScreenProps extends GateProps {
  onAdd: () => void;
  onCompare: () => void;
  onOpen: (photoId: string) => void;
  /** Leva à autorização (d) `album_coach`. */
  onCoachConsent: () => void;
}

/**
 * Lista do álbum. Sem a autorização (c), só o pedido dela. Com ela: fotos por data, "Adicionar foto", "Comparar", "Apagar"
 * e o atalho da autorização do treinador. Apagar tira as fotos da lista na hora e as devolve se a rota 95 falhar.
 */
export function AlbumScreen({ onAdd, onCompare, onOpen, onCoachConsent, ...gateProps }: AlbumScreenProps) {
  const { gate, sync, album } = useAlbumGate(gateProps);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState<'selected' | 'all' | null>(null);
  const [busy, setBusy] = useState(false);
  if (gate || !sync || !album) return gate ?? <StateLoading />;

  const { local, remote, reload } = album;
  if (local.status === 'loading') return <StateLoading />;
  if (local.status === 'error') return <StateError description={t.loadError} onRetry={reload} />;
  const items = local.items;
  if (items.length === 0 && (remote === 'loading' || remote === 'idle')) return <StateLoading />;
  if (items.length === 0 && remote === 'offline') {
    return (
      <StatePage footer={<Button label={messages.state.retry} onPress={reload} />}>
        <StateOffline keepsWorking={t.offlineEmpty} />
      </StatePage>
    );
  }
  if (items.length === 0 && remote === 'error') return <StateError description={t.loadError} onRetry={reload} />;

  const online = sync.online && remote !== 'offline';
  const coachState = sync.pack?.consents.album_coach ?? 'none';
  const coach = coachState === 'granted';
  const count = asking === 'all' ? items.length : selected.size;
  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
    setAsking(null);
  };
  const toggle = (photo: AlbumPhoto) =>
    setSelected((before) => {
      const next = new Set(before);
      if (next.has(photo.photoId)) next.delete(photo.photoId);
      else next.add(photo.photoId);
      return next;
    });
  const confirm = () => {
    const ids = asking === 'all' ? null : [...selected];
    setBusy(true);
    const done = album.remove(ids);
    stopSelecting(); // a lista já mostra o álbum sem as fotos
    void done.finally(() => setBusy(false));
  };

  return (
    <Page title={t.title}>
      <Paragraph>{coach ? t.coachSees : t.privacy}</Paragraph>
      <LinkRow label={t.coachConsent} badge={messages.consents.state[coachState === 'none' ? 'never' : coachState]} onPress={onCoachConsent} />
      {!online ? <Notice>{t.offline}</Notice> : null}
      {remote === 'error' ? <Notice>{t.loadError}</Notice> : null}
      {album.lastRemoval === 'done' ? <Notice>{t.removed}</Notice> : null}
      <Alert>{album.lastRemoval === 'failed' ? t.removeFailed : null}</Alert>

      {selecting ? (
        <View style={styles.actions}>
          <Paragraph>{t.selectHelp}</Paragraph>
          {!online ? <Notice>{t.removeNeedsInternet}</Notice> : null}
          {asking ? (
            <DeleteDialog count={count} busy={busy} onConfirm={confirm} onCancel={() => setAsking(null)} />
          ) : (
            <>
              <Button label={t.removeSelected(selected.size)} disabled={selected.size === 0 || !online} onPress={() => setAsking('selected')} />
              <Button variant="secondary" label={t.removeAll} disabled={!online} onPress={() => setAsking('all')} />
              <Button variant="secondary" label={t.cancel} onPress={stopSelecting} />
            </>
          )}
        </View>
      ) : (
        <View style={styles.actions}>
          <Button label={t.add} onPress={onAdd} />
          {comparableAngles(items).size > 0 ? <Button variant="secondary" label={t.compare} onPress={onCompare} /> : null}
          {items.length > 0 ? <Button variant="secondary" label={t.remove} accessibilityLabel={t.select} disabled={busy} onPress={() => setSelecting(true)} /> : null}
        </View>
      )}

      {items.length === 0 ? (
        <StateEmpty title={t.empty} description={t.emptyHelp} />
      ) : (
        <Section title={t.count(items.length)}>
          <PhotoGrid items={items} selecting={selecting} selected={selected} onPress={(photo) => (selecting ? toggle(photo) : onOpen(photo.photoId))} />
        </Section>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  actions: { gap: 8 },
  groups: { gap: 16 },
  group: { gap: 8 },
  date: { fontSize: 16, fontWeight: '600', color: theme.text },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: {
    minHeight: TOUCH_TARGET * 2, minWidth: 96, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingHorizontal: 12, borderWidth: 1, borderColor: theme.border, borderRadius: 4, backgroundColor: theme.background,
  },
  tileOn: { borderWidth: 2, borderColor: theme.accent },
  tileText: { fontSize: 16, color: theme.text },
  box: { width: 24, height: 24, borderWidth: 2, borderColor: theme.border, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: theme.accent },
  mark: { fontSize: 16, lineHeight: 20, fontWeight: '700', color: theme.accentFg },
});

import { useState, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/button';
import { Alert, Notice, Page, Paragraph } from '@/components/page';
import { StateConsentNeeded, StateForbidden, StateLoading } from '@/components/states';
import { messages } from '@/core/i18n/messages.pt-BR';
import { useSync, type SyncValue } from '@/core/sync/sync-provider';
import type { OfflinePack } from '@/core/sync/types';
import { useAlbum, type AlbumValue } from './album-store';
import { DeleteDialog } from './delete-dialog';

const t = messages.album;
type AlbumConsent = OfflinePack['consents']['album'];

/**
 * Pedido da autorização (c) `album`. Sem ela, a tela não mostra foto nem botão de adicionar.
 * `revoked` e `stale` (texto novo) dizem "Autorização desativada" e oferecem apagar o álbum, que não exige a autorização (L-22);
 * `none` e `declined` pedem a autorização.
 */
export function AlbumConsentGate({ state, onActivate, onErase, online }: {
  state: AlbumConsent | null;
  onActivate: () => void;
  /** Apaga o álbum inteiro pela rota 95. Só aparece com a autorização revogada ou com texto novo. */
  onErase?: () => Promise<unknown>;
  online: boolean;
}) {
  const off = state === 'revoked' || state === 'stale';
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const album = useAlbum();
  return (
    <Page title={off ? t.consentOff : t.consentTitle}>
      <View role="alert" style={styles.box}>
        <Paragraph>{off ? t.consentOffHelp : t.consentIntro}</Paragraph>
        <Paragraph>{messages.consents.kind.album.allows}</Paragraph>
        {state === 'stale' ? <Paragraph>{messages.consents.staleHelp}</Paragraph> : null}
      </View>
      <Button label={t.consentGo} onPress={onActivate} />
      {off && onErase ? (
        asking ? (
          <DeleteDialog count={null} busy={busy} onCancel={() => setAsking(false)} onConfirm={() => {
            setBusy(true);
            void onErase().finally(() => {
              setAsking(false);
              setBusy(false);
            });
          }} />
        ) : (
          <>
            {!online ? <Notice>{t.removeNeedsInternet}</Notice> : null}
            <Button variant="secondary" label={t.removeAll} disabled={!online} onPress={() => setAsking(true)} />
          </>
        )
      ) : null}
      {album?.lastRemoval === 'done' ? <Notice>{t.removed}</Notice> : null}
      <Alert>{album?.lastRemoval === 'failed' ? t.removeFailed : null}</Alert>
    </Page>
  );
}

export interface GateProps {
  isAthlete: boolean;
  onConsent: () => void;
}

/**
 * Os estados que valem antes de qualquer tela do álbum: sem acesso, carregando e sem autorização.
 * Devolve a tela do estado, ou `null` quando o álbum pode aparecer.
 */
export function useAlbumGate({ isAthlete, onConsent }: GateProps): { gate: ReactElement | null; sync: SyncValue | null; album: AlbumValue | null } {
  const sync = useSync();
  const album = useAlbum();
  let gate: ReactElement | null = null;
  if (!isAthlete || album?.remote === 'forbidden') gate = <StateForbidden />;
  else if (!sync || !album) gate = <StateLoading />;
  else if (!album.allowed) {
    const erase = () => album.remove(null);
    gate = <AlbumConsentGate state={sync.pack?.consents.album ?? null} onActivate={onConsent} onErase={erase} online={sync.online} />;
  } else if (album.remote === 'consent') gate = <StateConsentNeeded {...t.consentNeeded} onGo={onConsent} />;
  return { gate, sync, album };
}

const styles = StyleSheet.create({ box: { gap: 8 } });

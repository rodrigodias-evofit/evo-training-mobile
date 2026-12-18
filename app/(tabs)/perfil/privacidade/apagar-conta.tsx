import { Paths } from 'expo-file-system';
import { useCallback, useMemo } from 'react';
import { Platform } from 'react-native';
import { api } from '@/core/api';
import { auth, localStore } from '@/core/auth';
import { wipeLocal } from '@/core/auth/wipe-local';
import { useSync } from '@/core/sync/sync-provider';
import { countUnsent, createEraseFlow, EraseScreen, privacyApi } from '@/features/privacy';

const privacy = privacyApi(api);

/** Apaga os arquivos que o aplicativo deixou na pasta de cache do aparelho, como o PDF da semana. A web não guarda arquivo. */
async function clearCachedFiles() {
  if (Platform.OS === 'web') return;
  for (const entry of Paths.cache.list()) {
    try {
      entry.delete();
    } catch {
      // Um arquivo preso não impede o resto da limpeza.
    }
  }
}

export default function EraseRoute() {
  const sync = useSync();
  const engine = sync?.engine ?? null;
  const restart = sync?.restart;
  const flow = useMemo(
    () => createEraseFlow({
      store: localStore,
      engine,
      restart,
      send: (password) => privacy.requestDeletion(password),
      // Depois do 202: banco local, fila, arquivos e sessão. O guarda das abas leva ao login.
      wipe: async () => void (await wipeLocal({ engine, store: localStore, signOut: () => auth.logout(), clearFiles: clearCachedFiles })),
    }),
    [engine, restart],
  );
  const unsent = useCallback(() => countUnsent(localStore), []);
  return <EraseScreen flow={flow} online={sync?.online ?? true} unsent={unsent} />;
}

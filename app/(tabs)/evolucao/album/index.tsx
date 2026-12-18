import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { useSession } from '@/core/auth';
import { useSync } from '@/core/sync/sync-provider';
import { AlbumScreen } from '@/features/body/album/photo-grid';

export default function AlbumRoute() {
  const router = useRouter();
  const session = useSession();
  const refresh = useSync()?.refresh;
  // Ao abrir o álbum, o pacote é lido de novo: a autorização pode ter mudado na tela de autorizações.
  useFocusEffect(useCallback(() => void refresh?.().catch(() => undefined), [refresh]));
  const isAthlete = session.status === 'signedIn' && session.me.user.roles.athlete;
  return (
    <AlbumScreen
      isAthlete={isAthlete}
      onConsent={() => router.push('/perfil/autorizacoes/album')}
      onCoachConsent={() => router.push('/perfil/autorizacoes/album_coach')}
      onAdd={() => router.push('/evolucao/album/adicionar')}
      onCompare={() => router.push('/evolucao/album/comparar')}
      onOpen={(photoId) => router.push({ pathname: '/evolucao/album/[photoId]', params: { photoId } })}
    />
  );
}

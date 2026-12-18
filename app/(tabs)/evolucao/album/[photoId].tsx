import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { api } from '@/core/api';
import { useSession } from '@/core/auth';
import { apiBaseUrl, createPhotoApi } from '@/core/media/photo-upload';
import { PhotoScreen } from '@/features/body/album/compare-view';

/** Uma foto do álbum. O link (rota 89) é pedido de novo a cada abertura; a imagem não é gravada no aparelho. */
export default function AlbumPhotoRoute() {
  const router = useRouter();
  const session = useSession();
  const { photoId } = useLocalSearchParams<{ photoId: string }>();
  const photos = useMemo(() => createPhotoApi(api, apiBaseUrl()), []);
  if (!photoId) return <Redirect href="/evolucao/album" />;
  const isAthlete = session.status === 'signedIn' && session.me.user.roles.athlete;
  return (
    <PhotoScreen
      key={photoId}
      photoId={photoId}
      photos={photos}
      isAthlete={isAthlete}
      onConsent={() => router.push('/perfil/autorizacoes/album')}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/evolucao/album'))}
    />
  );
}

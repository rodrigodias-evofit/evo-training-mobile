import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { api } from '@/core/api';
import { useSession } from '@/core/auth';
import { apiBaseUrl, createPhotoApi, platformPhotoDeps } from '@/core/media/photo-upload';
import { AddPhotoScreen } from '@/features/body/album/add-photo-form';

/** Adicionar foto ao álbum. A foto é reduzida e perde o EXIF no aparelho, pelo mesmo preparo da foto de refeição. */
export default function AddAlbumPhotoRoute() {
  const router = useRouter();
  const session = useSession();
  const deps = useMemo(() => ({ photos: createPhotoApi(api, apiBaseUrl()), ...platformPhotoDeps() }), []);
  const isAthlete = session.status === 'signedIn' && session.me.user.roles.athlete;
  return (
    <AddPhotoScreen
      deps={deps}
      isAthlete={isAthlete}
      onConsent={() => router.push('/perfil/autorizacoes/album')}
      onDone={() => (router.canGoBack() ? router.back() : router.replace('/evolucao/album'))}
    />
  );
}

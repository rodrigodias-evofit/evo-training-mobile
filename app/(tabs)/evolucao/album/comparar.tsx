import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { api } from '@/core/api';
import { useSession } from '@/core/auth';
import { apiBaseUrl, createPhotoApi } from '@/core/media/photo-upload';
import { CompareScreen } from '@/features/body/album/compare-view';

/** Comparação de duas fotos do mesmo ângulo, lado a lado, com as medidas de cada data. */
export default function CompareAlbumRoute() {
  const router = useRouter();
  const session = useSession();
  const photos = useMemo(() => createPhotoApi(api, apiBaseUrl()), []);
  const isAthlete = session.status === 'signedIn' && session.me.user.roles.athlete;
  return <CompareScreen photos={photos} baseUrl={apiBaseUrl()} isAthlete={isAthlete} onConsent={() => router.push('/perfil/autorizacoes/album')} />;
}

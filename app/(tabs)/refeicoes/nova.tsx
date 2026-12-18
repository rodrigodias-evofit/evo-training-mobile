import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { api } from '@/core/api';
import { useSession } from '@/core/auth';
import { apiBaseUrl, createPhotoApi, platformPhotoDeps } from '@/core/media/photo-upload';
import { MealFormScreen } from '@/features/meals/meal-form';

export default function NewMealRoute() {
  const router = useRouter();
  const session = useSession();
  const deps = useMemo(() => ({ photos: createPhotoApi(api, apiBaseUrl()), ...platformPhotoDeps() }), []);
  const isAthlete = session.status === 'signedIn' && session.me.user.roles.athlete;
  return (
    <MealFormScreen
      meal={null}
      deps={deps}
      isAthlete={isAthlete}
      onDone={() => (router.canGoBack() ? router.back() : router.replace('/refeicoes'))}
      onConsent={() => router.push('/perfil/autorizacoes/health_diary')}
    />
  );
}

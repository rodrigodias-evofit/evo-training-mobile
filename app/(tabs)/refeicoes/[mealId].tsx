import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { api } from '@/core/api';
import { useSession } from '@/core/auth';
import { apiBaseUrl, createPhotoApi, platformPhotoDeps } from '@/core/media/photo-upload';
import { MealEditScreen } from '@/features/meals/meal-form';

export default function MealRoute() {
  const router = useRouter();
  const session = useSession();
  const { mealId } = useLocalSearchParams<{ mealId: string }>();
  const deps = useMemo(() => ({ photos: createPhotoApi(api, apiBaseUrl()), ...platformPhotoDeps() }), []);
  if (!mealId) return <Redirect href="/refeicoes" />;
  const isAthlete = session.status === 'signedIn' && session.me.user.roles.athlete;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/refeicoes'));
  return (
    <MealEditScreen
      mealId={mealId}
      deps={deps}
      isAthlete={isAthlete}
      onDone={back}
      onBack={back}
      onConsent={() => router.push('/perfil/autorizacoes/health_diary')}
    />
  );
}

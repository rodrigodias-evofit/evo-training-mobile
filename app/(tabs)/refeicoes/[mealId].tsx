import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { api } from '@/core/api';
import { useSession } from '@/core/auth';
import { apiBaseUrl, createPhotoApi, platformPhotoDeps } from '@/core/media/photo-upload';
import { MealAnalysisPanel } from '@/features/meals/analysis/analysis-panel';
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
    <View style={{ flex: 1 }}>
      {/* HIST-ET-024: painel "Analisar" em cima do formulário da refeição. */}
      <MealAnalysisPanel client={api} mealId={mealId} isAthlete={isAthlete} onConsent={() => router.push('/perfil/autorizacoes/meal_ai')} />
      <MealEditScreen
        mealId={mealId}
        deps={deps}
        isAthlete={isAthlete}
        onDone={back}
        onBack={back}
        onConsent={() => router.push('/perfil/autorizacoes/health_diary')}
      />
    </View>
  );
}

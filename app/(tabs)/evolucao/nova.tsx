import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSession } from '@/core/auth';
import { MeasurementEditScreen, MeasurementFormScreen } from '@/features/body/measurements/measurement-form';

/** Nova medida; com `?id=`, edição da medida guardada no aparelho (mesmo id, `rev + 1`). */
export default function NewMeasurementRoute() {
  const router = useRouter();
  const session = useSession();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isAthlete = session.status === 'signedIn' && session.me.user.roles.athlete;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/evolucao'));
  const onConsent = () => router.push('/perfil/autorizacoes/health_diary');
  if (id) return <MeasurementEditScreen measurementId={id} isAthlete={isAthlete} onDone={back} onBack={back} onConsent={onConsent} />;
  return <MeasurementFormScreen measurement={null} isAthlete={isAthlete} onDone={back} onConsent={onConsent} />;
}

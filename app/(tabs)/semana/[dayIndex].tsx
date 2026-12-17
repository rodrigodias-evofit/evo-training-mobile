import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/button';
import { api } from '@/core/api';
import { createPdfApi } from '@/core/api/pdf-api';
import { auth } from '@/core/auth';
import { messages } from '@/core/i18n/messages.pt-BR';
import { DayScreen, PdfButton, useRefreshOnFocus, useWeekVersion } from '@/features/training';

export default function DayRoute() {
  const router = useRouter();
  const { dayIndex, semana } = useLocalSearchParams<{ dayIndex: string; semana?: string }>();
  const pdf = useMemo(() => createPdfApi(api), []);
  const which = semana === 'proxima' ? 'next' : 'current';
  const versionId = useWeekVersion(which);
  useRefreshOnFocus();
  if (!/^[1-7]$/.test(dayIndex)) return <Redirect href="/semana" />;
  const day = Number(dayIndex);
  return (
    <View style={{ flex: 1 }}>
      <DayScreen dayIndex={day} which={which} onConsent={() => void auth.me()} />
      {versionId ? (
        <View style={{ padding: 16, gap: 8 }}>
          {/* Só a semana atual tem treino para registrar. */}
          {which === 'current' ? (
            <Button label={messages.training.trainThisDay} accessibilityLabel={messages.training.trainThisDayLabel(day)} onPress={() => router.push(`/hoje/${day}`)} />
          ) : null}
          <PdfButton pdf={pdf} versionId={versionId} />
        </View>
      ) : null}
    </View>
  );
}

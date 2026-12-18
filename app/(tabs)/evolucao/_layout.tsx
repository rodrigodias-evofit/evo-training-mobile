import { ScreenLayout, stackOptions } from '@/components/background';
import { Stack } from 'expo-router';
import { messages } from '@/core/i18n/messages.pt-BR';

// Um link direto para o histórico ou o formulário também tem como voltar à evolução.
export const unstable_settings = { initialRouteName: 'index' };

/** Pilha da aba "Evolução" (HIST-ET-025). */
export default function EvolutionLayout() {
  return (
    <Stack screenOptions={stackOptions} screenLayout={ScreenLayout}>
      <Stack.Screen name="index" options={{ headerShown: false, title: messages.measurements.title }} />
      <Stack.Screen name="nova" options={{ title: messages.measurements.newTitle }} />
      <Stack.Screen name="historico" options={{ title: messages.measurements.historyTitle }} />
    </Stack>
  );
}

import { ScreenLayout, stackOptions } from '@/components/background';
import { Stack } from 'expo-router';
import { messages } from '@/core/i18n/messages.pt-BR';

// Um link direto para uma tela do treino também tem como voltar a "Hoje".
export const unstable_settings = { initialRouteName: 'index' };

/** Uma pilha só para o treino de hoje. Sem ela, cada tela do treino viraria uma aba. */
export default function TodayLayout() {
  return (
    <Stack screenOptions={stackOptions} screenLayout={ScreenLayout}>
      <Stack.Screen name="index" options={{ headerShown: false, title: messages.tabs.today }} />
      <Stack.Screen name="[dayIndex]" options={{ title: messages.week.dayTitle }} />
      <Stack.Screen name="finish" options={{ title: messages.training.finishTitle }} />
      <Stack.Screen name="pain" options={{ title: messages.training.painTitle }} />
      <Stack.Screen name="pending" options={{ title: messages.training.pendingTitle }} />
    </Stack>
  );
}

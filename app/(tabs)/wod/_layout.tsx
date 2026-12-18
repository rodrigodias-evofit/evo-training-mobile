import { ScreenLayout, stackOptions } from '@/components/background';
import { Stack } from 'expo-router';
import { messages } from '@/core/i18n/messages.pt-BR';

// Um link direto para um WOD também tem como voltar à lista.
export const unstable_settings = { initialRouteName: 'index' };

/** Uma pilha só para o WOD: a lista e o detalhe. */
export default function WodLayout() {
  return (
    <Stack screenOptions={stackOptions} screenLayout={ScreenLayout}>
      <Stack.Screen name="index" options={{ headerShown: false, title: messages.wod.listTitle }} />
      <Stack.Screen name="[wodId]" options={{ title: messages.wod.detailTitle }} />
    </Stack>
  );
}

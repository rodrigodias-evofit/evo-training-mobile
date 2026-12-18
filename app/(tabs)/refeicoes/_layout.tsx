import { ScreenLayout, stackOptions } from '@/components/background';
import { Stack } from 'expo-router';
import { messages } from '@/core/i18n/messages.pt-BR';

// Um link direto para uma refeição também tem como voltar à lista.
export const unstable_settings = { initialRouteName: 'index' };

/** Pilha da aba "Refeições" (HIST-ET-023). */
export default function MealsLayout() {
  return (
    <Stack screenOptions={stackOptions} screenLayout={ScreenLayout}>
      <Stack.Screen name="index" options={{ headerShown: false, title: messages.meals.title }} />
      <Stack.Screen name="nova" options={{ title: messages.meals.newTitle }} />
      <Stack.Screen name="[mealId]" options={{ title: messages.meals.editTitle }} />
    </Stack>
  );
}

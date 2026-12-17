import { Stack } from 'expo-router';
import { messages } from '@/core/i18n/messages.pt-BR';

// Um link direto para um dia também tem como voltar à semana.
export const unstable_settings = { initialRouteName: 'index' };

/** Uma pilha só para a semana. Sem ela, cada dia viraria uma aba. */
export default function WeekLayout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: messages.tabs.week }} />
      <Stack.Screen name="[dayIndex]" options={{ title: messages.week.dayTitle }} />
    </Stack>
  );
}

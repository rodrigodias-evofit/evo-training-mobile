import { Stack } from 'expo-router';
import { messages } from '@/core/i18n/messages.pt-BR';

// Um link direto para uma tela de dentro também tem como voltar ao menu.
export const unstable_settings = { initialRouteName: 'index' };

/** Uma pilha só para o perfil. Sem ela, cada tela nova de `perfil/` viraria uma aba. */
export default function ProfileLayout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: messages.profile.title }} />
      <Stack.Screen name="aparelhos" options={{ title: messages.devices.title }} />
    </Stack>
  );
}

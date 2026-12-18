import { ScreenLayout, stackOptions } from '@/components/background';
import { Stack } from 'expo-router';
import { messages } from '@/core/i18n/messages.pt-BR';

// Um link direto para uma tela de dentro também tem como voltar ao menu.
export const unstable_settings = { initialRouteName: 'index' };

/** Uma pilha só para o perfil. Sem ela, cada tela nova de `perfil/` viraria uma aba. */
export default function ProfileLayout() {
  return (
    <Stack screenOptions={stackOptions} screenLayout={ScreenLayout}>
      <Stack.Screen name="index" options={{ headerShown: false, title: messages.profile.title }} />
      <Stack.Screen name="aparelhos" options={{ title: messages.devices.title }} />
      <Stack.Screen name="autorizacoes/index" options={{ title: messages.consents.title }} />
      <Stack.Screen name="autorizacoes/[kind]" options={{ title: messages.consents.title }} />
      <Stack.Screen name="ficha/index" options={{ title: messages.sheet.title }} />
      <Stack.Screen name="ficha/lesoes" options={{ title: messages.injuries.title }} />
      <Stack.Screen name="ficha/marcas" options={{ title: messages.marks.title }} />
      {/* HIST-ET-027: as telas de privacidade ficam nesta pilha, com um cabeçalho só e a seta de voltar. */}
      <Stack.Screen name="privacidade/index" options={{ title: messages.privacy.title }} />
      <Stack.Screen name="privacidade/meus-dados" options={{ title: messages.privacy.me.title }} />
      <Stack.Screen name="privacidade/exportar" options={{ title: messages.privacy.export.title }} />
      <Stack.Screen name="privacidade/acessos" options={{ title: messages.privacy.access.title }} />
      <Stack.Screen name="privacidade/apagar-conta" options={{ title: messages.privacy.erase.title }} />
      <Stack.Screen name="privacidade/aviso" options={{ title: messages.privacy.notice.title }} />
    </Stack>
  );
}

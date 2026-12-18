import { ScreenLayout, stackOptions } from '@/components/background';
import { Stack } from 'expo-router';
import { api } from '@/core/api';
import { messages } from '@/core/i18n/messages.pt-BR';
import { AlbumProvider } from '@/features/body/album/album-store';

// Um link direto para uma foto também tem como voltar ao álbum.
export const unstable_settings = { initialRouteName: 'index' };

/**
 * Pilha do álbum de evolução (HIST-ET-026), dentro da aba "Evolução". O cabeçalho é desta pilha: o da pilha de fora fica escondido.
 * O `AlbumProvider` é comum às telas: apagar numa tela tira a foto de todas.
 */
export default function AlbumLayout() {
  return (
    <AlbumProvider client={api}>
      <Stack.Screen options={{ headerShown: false }} />
      <Stack screenOptions={stackOptions} screenLayout={ScreenLayout}>
        <Stack.Screen name="index" options={{ title: messages.album.title }} />
        <Stack.Screen name="adicionar" options={{ title: messages.album.addTitle }} />
        <Stack.Screen name="comparar" options={{ title: messages.album.compareTitle }} />
        <Stack.Screen name="[photoId]" options={{ title: messages.album.photoTitle }} />
      </Stack>
    </AlbumProvider>
  );
}

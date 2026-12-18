import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/button';
import { api } from '@/core/api';
import { useSession } from '@/core/auth';
import { messages } from '@/core/i18n/messages.pt-BR';
import { useSync } from '@/core/sync/sync-provider';
import { theme } from '@/core/theme';
import { EvolutionScreen } from '@/features/body/measurements/evolution-screens';

export default function EvolutionRoute() {
  const router = useRouter();
  const session = useSession();
  const sync = useSync();
  const refresh = sync?.refresh;
  const engine = sync?.engine;
  // Ao abrir a aba, o pacote é lido de novo: a autorização pode ter mudado na tela de autorizações.
  // Depois, o envio roda uma vez: a medida retida sai logo depois do novo aceite.
  useFocusEffect(useCallback(() => void refresh?.().then(() => engine?.flush()).catch(() => undefined), [refresh, engine]));
  const isAthlete = session.status === 'signedIn' && session.me.user.roles.athlete;
  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <EvolutionScreen
        client={api}
        isAthlete={isAthlete}
        onAdd={() => router.push('/evolucao/nova')}
        onHistory={() => router.push('/evolucao/historico')}
        onConsent={() => router.push('/perfil/autorizacoes/health_diary')}
        onLater={() => router.navigate('/hoje')}
        onOpenPending={() => router.push('/hoje/pending')}
      />
      {/* HIST-ET-026: o álbum tem a própria autorização (c); o botão aparece em todos os estados da tela de medidas. */}
      <View style={{ padding: 16 }}><Button variant="secondary" label={messages.album.open} onPress={() => router.push('/evolucao/album')} /></View>
    </View>
  );
}

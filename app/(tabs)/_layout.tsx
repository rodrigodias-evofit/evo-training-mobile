import { Tabs } from 'expo-router/js-tabs';
import { useCallback, useEffect, type ReactNode } from 'react';
import { AppState, Image, StyleSheet, View, type ColorValue } from 'react-native';
import { api } from '@/core/api';
import { auth, localStore, refreshMeOnForeground, useSession } from '@/core/auth';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { SessionGate } from '@/features/settings';
import { SyncProvider } from '@/core/sync/sync-provider';
import { WeekProvider, withOfflinePack, type WeekSource } from '@/features/training';

const homeIcon = require('@/assets/images/tabIcons/home.png');

const ProfileIcon = ({ color, size }: { color: ColorValue; size: number }) => (
  <View style={[styles.person, { width: size, height: size }]}>
    <View style={{ width: size * 0.4, height: size * 0.4, borderRadius: size, backgroundColor: color }} />
    <View style={{ width: size * 0.75, height: size * 0.38, borderTopLeftRadius: size, borderTopRightRadius: size, backgroundColor: color }} />
  </View>
);

const WeekIcon = ({ color, size }: { color: ColorValue; size: number }) => (
  <View style={{ width: size, height: size, padding: size * 0.1 }}>
    <View style={{ flex: 1, borderWidth: 2, borderTopWidth: size * 0.25, borderColor: color, borderRadius: 3 }} />
  </View>
);

const WodIcon = ({ color, size }: { color: ColorValue; size: number }) => (
  <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
    <View style={{ width: size * 0.8, height: size * 0.3, borderRadius: 2, backgroundColor: color }} />
  </View>
);

// HIST-ET-023: prato visto de cima.
const MealIcon = ({ color, size }: { color: ColorValue; size: number }) => (
  <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
    <View style={{ width: size * 0.85, height: size * 0.85, borderRadius: size, borderWidth: 2, borderColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size * 0.4, height: size * 0.4, borderRadius: size, borderWidth: 2, borderColor: color }} />
    </View>
  </View>
);

// HIST-ET-025: três barras que sobem, como um gráfico.
const EvolutionIcon = ({ color, size }: { color: ColorValue; size: number }) => (
  <View style={{ width: size, height: size, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: size * 0.1, paddingBottom: size * 0.1 }}>
    {[0.35, 0.55, 0.8].map((h) => <View key={h} style={{ width: size * 0.18, height: size * h, borderRadius: 2, backgroundColor: color }} />)}
  </View>
);

const isCurrentUser = (userId: string) => {
  const session = auth.getState();
  return session.status === 'signedIn' && session.me.user.id === userId;
};

/**
 * Liga a semana e o envio dos registros ao aluno da sessão. Fica dentro do `SessionGate`, que desmonta tudo quando a sessão acaba.
 * Sem internet, a semana vem do pacote guardado no aparelho (HIST-ET-019, L-106).
 */
function SessionWeek({ children }: { children: ReactNode }) {
  const session = useSession();
  const userId = session.status === 'signedIn' ? session.me.user.id : null;
  const wrapSource = useCallback(
    (base: WeekSource) => (userId ? withOfflinePack(base, { store: localStore, userId, isCurrentUser, now: Date.now }) : base),
    [userId],
  );
  // Aviso novo com o aplicativo aberto: ao voltar para a frente, lê /v1/me e o SessionGate leva à tela de termos.
  useEffect(() => (userId ? refreshMeOnForeground(AppState, () => auth.me()) : undefined), [userId]);
  if (!userId) return null;
  return (
    <SyncProvider client={api} store={localStore} userId={userId} isCurrentUser={isCurrentUser}>
      <WeekProvider client={api} store={localStore} userId={userId} isCurrentUser={isCurrentUser} wrapSource={wrapSource}>{children}</WeekProvider>
    </SyncProvider>
  );
}

export default function TabsLayout() {
  return (
    <SessionGate area="app">
      <SessionWeek>
        <Tabs screenOptions={{ tabBarActiveTintColor: theme.accent }}>
          {/* O cabeçalho de "Hoje" é da pilha em `hoje/_layout.tsx`. */}
          <Tabs.Screen
            name="hoje"
            options={{
              title: messages.tabs.today,
              headerShown: false,
              tabBarIcon: ({ color, size }) => <Image source={homeIcon} tintColor={color as string} style={{ width: size, height: size }} />,
            }}
          />
          {/* O cabeçalho é da pilha em `semana/_layout.tsx`, `wod/_layout.tsx` e `perfil/_layout.tsx`. */}
          <Tabs.Screen name="semana" options={{ title: messages.tabs.week, headerShown: false, tabBarIcon: WeekIcon }} />
          <Tabs.Screen name="wod" options={{ title: messages.tabs.wod, headerShown: false, tabBarIcon: WodIcon }} />
          <Tabs.Screen name="perfil" options={{ title: messages.tabs.profile, headerShown: false, tabBarIcon: ProfileIcon }} />
          {/* HIST-ET-023: refeições. O cabeçalho é da pilha em `refeicoes/_layout.tsx`. */}
          <Tabs.Screen name="refeicoes" options={{ title: messages.meals.tab, headerShown: false, tabBarIcon: MealIcon }} />
          {/* HIST-ET-025: peso e medidas. O cabeçalho é da pilha em `evolucao/_layout.tsx`. */}
          <Tabs.Screen name="evolucao" options={{ title: messages.measurements.tab, headerShown: false, tabBarIcon: EvolutionIcon }} />
        </Tabs>
      </SessionWeek>
    </SessionGate>
  );
}

const styles = StyleSheet.create({ person: { alignItems: 'center', justifyContent: 'space-evenly' } });

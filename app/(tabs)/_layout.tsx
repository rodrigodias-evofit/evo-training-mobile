import { Tabs } from 'expo-router/js-tabs';
import type { ReactNode } from 'react';
import { Image, StyleSheet, View, type ColorValue } from 'react-native';
import { api } from '@/core/api';
import { auth, localStore, useSession } from '@/core/auth';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { SessionGate } from '@/features/settings';
import { WeekProvider } from '@/features/training';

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

const isCurrentUser = (userId: string) => {
  const session = auth.getState();
  return session.status === 'signedIn' && session.me.user.id === userId;
};

/** Liga a semana ao aluno da sessão. Fica dentro do `SessionGate`, que desmonta tudo quando a sessão acaba. */
function SessionWeek({ children }: { children: ReactNode }) {
  const session = useSession();
  if (session.status !== 'signedIn') return null;
  return <WeekProvider client={api} store={localStore} userId={session.me.user.id} isCurrentUser={isCurrentUser}>{children}</WeekProvider>;
}

export default function TabsLayout() {
  return (
    <SessionGate area="app">
      <SessionWeek>
        <Tabs screenOptions={{ tabBarActiveTintColor: theme.accent }}>
          <Tabs.Screen
            name="hoje/index"
            options={{
              title: messages.tabs.today,
              tabBarIcon: ({ color, size }) => <Image source={homeIcon} tintColor={color as string} style={{ width: size, height: size }} />,
            }}
          />
          {/* O cabeçalho é da pilha em `semana/_layout.tsx` e em `perfil/_layout.tsx`. */}
          <Tabs.Screen name="semana" options={{ title: messages.tabs.week, headerShown: false, tabBarIcon: WeekIcon }} />
          <Tabs.Screen name="perfil" options={{ title: messages.tabs.profile, headerShown: false, tabBarIcon: ProfileIcon }} />
        </Tabs>
      </SessionWeek>
    </SessionGate>
  );
}

const styles = StyleSheet.create({ person: { alignItems: 'center', justifyContent: 'space-evenly' } });

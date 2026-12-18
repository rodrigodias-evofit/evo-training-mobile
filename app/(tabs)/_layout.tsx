import { PlatformPressable } from 'expo-router/react-navigation';
import { Calendar, ChartColumn, Dumbbell, House, Target, User } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Frost, frostStyle } from '@/components/frost';
import { Tabs } from 'expo-router/js-tabs';
import { useCallback, useEffect, type ReactNode } from 'react';
import { AppState, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { api } from '@/core/api';
import { auth, localStore, refreshMeOnForeground, useSession } from '@/core/auth';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { SessionGate } from '@/features/settings';
import { SyncProvider } from '@/core/sync/sync-provider';
import { WeekProvider, withOfflinePack, type WeekSource } from '@/features/training';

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

const tabs = [
  ['hoje', messages.tabs.today, House],
  ['semana', messages.tabs.week, Calendar],
  ['wod', messages.tabs.wod, Dumbbell],
  ['perfil', messages.tabs.profile, User],
  ['refeicoes', messages.meals.tab, Target],
  ['evolucao', messages.measurements.tab, ChartColumn],
] as const;

function TabBackground() {
  return <View style={styles.back}><Frost radius={theme.blur.nav} color={theme.nav} /></View>;
}

export default function TabsLayout() {
  const { bottom } = useSafeAreaInsets();
  const narrow = useWindowDimensions().width < 370;
  return (
    <SessionGate area="app">
      <SessionWeek>
        <Tabs screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: theme.accent,
          tabBarInactiveTintColor: theme.textMuted,
          tabBarStyle: [styles.bar, { height: 66 + bottom, paddingBottom: bottom + 8 }],
          tabBarBackground: TabBackground,
          tabBarIconStyle: { height: 22, width: 24 },
          tabBarLabelPosition: 'below-icon',
          tabBarButton: (props) => <PlatformPressable {...props} style={[props.style, styles.tab]} aria-current={props['aria-selected'] ? 'page' : undefined} />,
        }}>
          {tabs.map(([name, title, Icon]) => (
            <Tabs.Screen key={name} name={name} options={{
              title, tabBarAccessibilityLabel: title,
              tabBarItemStyle: narrow ? { flex: name === 'refeicoes' || name === 'evolucao' ? 1.36 : 1, minWidth: 44 } : undefined,
              tabBarIcon: ({ color }) => <Icon size={20} strokeWidth={2} color={color} aria-hidden />,
              tabBarLabel: ({ focused, color }) => (
                <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.label, focused && styles.active, { color }]}>{title}</Text>
              ),
            }} />
          ))}
        </Tabs>
      </SessionWeek>
    </SessionGate>
  );
}

const styles = StyleSheet.create({
  tab: { padding: 0, minHeight: 44, justifyContent: 'center', gap: 1 },
  back: { ...StyleSheet.absoluteFill, ...frostStyle(theme.blur.nav), backgroundColor: theme.nav, borderTopWidth: theme.borderWidth, borderTopColor: theme.navBorder },
  bar: { backgroundColor: 'transparent', paddingTop: 10, borderTopWidth: 0, elevation: 0 },
  label: { fontFamily: theme.font.medium, fontSize: 10 },
  active: { fontFamily: theme.font.heavy, textTransform: 'uppercase' },
});

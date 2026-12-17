import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { Image } from 'react-native';
import { StateLoading } from '@/components/states';
import { tokenVault } from '@/core/api';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';

const homeIcon = require('@/assets/images/tabIcons/home.png');

export default function TabsLayout() {
  const [session, setSession] = useState<'checking' | 'in' | 'out'>('checking');

  useEffect(() => {
    // Se o vault falhar, o aluno entra de novo. Só a API valida o token.
    tokenVault.get().then((token) => setSession(token ? 'in' : 'out'), () => setSession('out'));
  }, []);

  if (session === 'checking') return <StateLoading />;
  if (session === 'out') return <Redirect href="/login" />;
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: theme.accent }}>
      <Tabs.Screen
        name="hoje/index"
        options={{
          title: messages.tabs.today,
          tabBarIcon: ({ color, size }) => <Image source={homeIcon} tintColor={color as string} style={{ width: size, height: size }} />,
        }}
      />
    </Tabs>
  );
}

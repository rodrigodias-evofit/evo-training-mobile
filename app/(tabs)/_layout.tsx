import { Tabs } from 'expo-router/js-tabs';
import { Image, StyleSheet, View, type ColorValue } from 'react-native';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { SessionGate } from '@/features/settings';

const homeIcon = require('@/assets/images/tabIcons/home.png');

const ProfileIcon = ({ color, size }: { color: ColorValue; size: number }) => (
  <View style={[styles.person, { width: size, height: size }]}>
    <View style={{ width: size * 0.4, height: size * 0.4, borderRadius: size, backgroundColor: color }} />
    <View style={{ width: size * 0.75, height: size * 0.38, borderTopLeftRadius: size, borderTopRightRadius: size, backgroundColor: color }} />
  </View>
);

export default function TabsLayout() {
  return (
    <SessionGate area="app">
      <Tabs screenOptions={{ tabBarActiveTintColor: theme.accent }}>
        <Tabs.Screen
          name="hoje/index"
          options={{
            title: messages.tabs.today,
            tabBarIcon: ({ color, size }) => <Image source={homeIcon} tintColor={color as string} style={{ width: size, height: size }} />,
          }}
        />
        {/* O cabeçalho é da pilha em `perfil/_layout.tsx`. */}
        <Tabs.Screen name="perfil" options={{ title: messages.tabs.profile, headerShown: false, tabBarIcon: ProfileIcon }} />
      </Tabs>
    </SessionGate>
  );
}

const styles = StyleSheet.create({ person: { alignItems: 'center', justifyContent: 'space-evenly' } });

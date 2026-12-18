import { router } from 'expo-router';
import { HeaderBackButton } from 'expo-router/react-navigation';
import { messages } from '@/core/i18n/messages.pt-BR';
import { BlurTargetView } from 'expo-blur';
import { useId, useRef, type ComponentRef, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { theme, type } from '@/core/theme';
import { BlurTarget } from './blur-target';

// O deslocamento fica no gradiente para a imagem caber inteira na largura da tela.
function Blob({ size, center, color, opacity }: { size: number; center: number; color: string; opacity: number }) {
  const id = useId().replace(/[^a-z0-9]/gi, '');
  return (
    <Svg width={size} height={size}>
      <Defs>
        <RadialGradient id={id} gradientUnits="userSpaceOnUse" cx={center} cy={size / 2} r={size / 2}>
          <Stop offset="0" stopColor={color} stopOpacity={opacity} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width={size} height={size} fill={`url(#${id})`} />
    </Svg>
  );
}

export function BackgroundBlobs() {
  return (
    <View pointerEvents="none" aria-hidden style={styles.bg}>
      <View style={styles.sun}><Blob size={280} center={195} color={theme.yellow} opacity={0.30} /></View>
      <View style={styles.green}><Blob size={300} center={24} color={theme.accent} opacity={0.18} /></View>
      <View style={styles.blue}><Blob size={260} center={212} color={theme.blue} opacity={0.16} /></View>
    </View>
  );
}

export function ScreenLayout({ children, route }: { children: ReactNode; route: { name: string } }) {
  return <ScreenBackground root={route.name === 'index'}>{children}</ScreenBackground>;
}

function ScreenBackground({ children, root }: { children: ReactNode; root: boolean }) {
  const target = useRef<ComponentRef<typeof BlurTargetView>>(null);
  return (
    <View style={styles.screen}>
      <BlurTargetView ref={target} style={StyleSheet.absoluteFill} pointerEvents="none"><BackgroundBlobs /></BlurTargetView>
      <BlurTarget.Provider value={target}>
        <SafeAreaView style={styles.screen} edges={root ? ['top', 'left', 'right'] : ['left', 'right']}>{children}</SafeAreaView>
      </BlurTarget.Provider>
    </View>
  );
}

export const stackOptions = {
  headerLeft: Platform.OS === 'web' ? ({ canGoBack, href, label }: { canGoBack?: boolean; href?: string; label?: string }) =>
    canGoBack ? <HeaderBackButton href={href} label={label} accessibilityLabel={messages.back} tintColor={theme.text}
      onPress={() => router.back()} style={{ minHeight: 44, minWidth: 44 }} /> : null : undefined,
  headerShadowVisible: false, headerTintColor: theme.text, headerStyle: { backgroundColor: theme.background },
  headerTitle: ({ children }: { children: string }) => (
    <Text role="heading" numberOfLines={2} adjustsFontSizeToFit style={styles.title}>{children}</Text>
  ),
  contentStyle: { backgroundColor: theme.background },
};

const styles = StyleSheet.create({
  title: { ...type.section, fontSize: 17 },
  screen: { flex: 1 },
  bg: { ...StyleSheet.absoluteFill, backgroundColor: theme.background, overflow: 'hidden' },
  sun: { position: 'absolute', right: 0, top: -64 },
  green: { position: 'absolute', left: 0, top: '42%', marginTop: -100 },
  blue: { position: 'absolute', bottom: -44, right: 0 },
});

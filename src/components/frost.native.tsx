import { BlurView } from 'expo-blur';
import { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { theme } from '@/core/theme';
import { BlurTarget } from './blur-target';

export function Frost({ radius, color }: { radius: number; color: string }) {
  const target = useContext(BlurTarget);
  return (
    <BlurView pointerEvents="none" style={StyleSheet.absoluteFill} tint={color === theme.hero ? 'dark' : 'light'} intensity={radius}
      blurTarget={target} blurMethod={target ? 'dimezisBlurViewSdk31Plus' : 'none'}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color }]} />
    </BlurView>
  );
}

export function frostStyle(_radius: number) {
  return {};
}

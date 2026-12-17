import { Stack, useSegments } from 'expo-router';
import { SessionGate } from '@/features/settings';

export default function AuthLayout() {
  const segments: string[] = useSegments();
  return (
    <SessionGate area={segments.at(-1) === 'terms' ? 'terms' : 'public'}>
      <Stack screenOptions={{ headerShown: false }} />
    </SessionGate>
  );
}

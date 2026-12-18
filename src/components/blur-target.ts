import type { BlurTargetView } from 'expo-blur';
import { createContext, type ComponentRef, type RefObject } from 'react';

export const BlurTarget = createContext<RefObject<ComponentRef<typeof BlurTargetView> | null> | undefined>(undefined);

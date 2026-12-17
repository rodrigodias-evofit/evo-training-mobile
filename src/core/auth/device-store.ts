import { ExpoSqliteStore } from '@/core/db/expo-sqlite-store';
import type { LocalStore } from '@/core/db/local-store';

export const createDeviceStore = (): LocalStore => new ExpoSqliteStore();

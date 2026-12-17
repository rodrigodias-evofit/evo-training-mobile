import type { LocalStore } from '@/core/db/local-store';
import { MemoryStore } from '@/core/db/memory-store';

// A exportação web só serve a teste. Este arquivo deixa o `expo-sqlite` fora do pacote dela.
export const createDeviceStore = (): LocalStore => new MemoryStore();

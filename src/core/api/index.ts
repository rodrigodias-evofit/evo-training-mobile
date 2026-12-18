import { Platform } from 'react-native';
import { createApiClient } from '@/api/client';
import { SecureStoreVault } from '@/core/auth/secure-store-vault';
import { MemoryVault, type TokenVault } from '@/core/auth/token-vault';

// O `expo-secure-store` não existe no navegador. A exportação web só serve a teste, e nela o token fica na memória.
export const tokenVault: TokenVault = Platform.OS === 'web' ? new MemoryVault() : new SecureStoreVault();

/** Endereço da API. O link da cópia dos dados (rota 99) vem relativo a ele (HIST-ET-027). */
export const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL || 'http://127.0.0.1:4310';

export const api = createApiClient({
  baseUrl: apiBaseUrl,
  getToken: () => tokenVault.get(),
});

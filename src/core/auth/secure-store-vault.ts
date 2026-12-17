import * as SecureStore from 'expo-secure-store';
import type { TokenVault } from './token-vault';

const TOKEN_KEY = 'evo_token';

// O token não sai deste aparelho: não entra em cópia de segurança nem passa para outro aparelho.
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** Guarda o token no Keychain (iOS) ou no Keystore (Android), sem pedir biometria. */
export class SecureStoreVault implements TokenVault {
  get() {
    return SecureStore.getItemAsync(TOKEN_KEY, OPTIONS);
  }

  set(token: string) {
    return SecureStore.setItemAsync(TOKEN_KEY, token, OPTIONS);
  }

  clear() {
    return SecureStore.deleteItemAsync(TOKEN_KEY, OPTIONS);
  }
}

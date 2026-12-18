import { useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { api, tokenVault } from '@/core/api';
import { AuthService } from './auth-service';
import { deviceLabel } from './device-label';
import { createDeviceStore } from './device-store';
import { SecureSessionRecord } from './secure-session-record';
import { MemorySessionRecord } from './session-record';

/** O banco local do aplicativo. O `AuthService` o abre para o usuário da sessão; ninguém mais chama `open`. */
export const localStore = createDeviceStore();

export const auth = new AuthService({
  client: api,
  vault: tokenVault,
  record: Platform.OS === 'web' ? new MemorySessionRecord() : new SecureSessionRecord(),
  store: localStore,
  deviceLabel: deviceLabel(),
});

/** Estado da sessão. A primeira tela que o usa dispara a leitura da sessão guardada. */
export function useSession() {
  const session = useSyncExternalStore(auth.subscribe, auth.getState, auth.getState);
  useEffect(() => {
    if (auth.getState().status === 'checking') void auth.restore();
  }, []);
  return session;
}

export type { AcceptResult, InviteAnswer, LoginResult } from './auth-service';
export { refreshMeOnForeground } from './foreground';
export { redirectFor, type Area, type Me, type SessionState } from './session-state';

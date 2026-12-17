import * as SecureStore from 'expo-secure-store';
import type { SessionRecord, SessionRecordStore } from './session-record';

const RECORD_KEY = 'evo_session';
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** Fica no cofre, e não em armazenamento aberto, porque o `userId` identifica o aluno. */
export class SecureSessionRecord implements SessionRecordStore {
  async get() {
    const text = await SecureStore.getItemAsync(RECORD_KEY, OPTIONS);
    return text === null ? null : (JSON.parse(text) as SessionRecord);
  }

  set({ userId, ended }: SessionRecord) {
    return SecureStore.setItemAsync(RECORD_KEY, JSON.stringify({ userId, ended }), OPTIONS);
  }

  clear() {
    return SecureStore.deleteItemAsync(RECORD_KEY, OPTIONS);
  }
}

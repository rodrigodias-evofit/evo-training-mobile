import type { LocalStore } from '@/core/db/local-store';
import { SYNC_KEYS } from './outbox';

/**
 * O banco local vem de `createDeviceStore` (`@/core/auth`): `MemoryStore` na web e `ExpoSqliteStore` no aparelho,
 * aberto pelo `AuthService` com o arquivo do usuário. Aqui o envio marca o dono da fila e o id do aparelho.
 * Um banco com dono diferente não é marcado de novo: o motor recusa enviar a fila de outra conta.
 */
export async function claimStore(store: LocalStore, userId: string, newId: () => string): Promise<{ owner: string; deviceId: string }> {
  return store.transaction(async () => {
    let owner = await store.get(SYNC_KEYS.owner);
    if (owner === null) {
      owner = userId;
      await store.put(SYNC_KEYS.owner, userId);
    }
    let deviceId = await store.get(SYNC_KEYS.deviceId);
    if (deviceId === null) {
      deviceId = newId();
      await store.put(SYNC_KEYS.deviceId, deviceId);
    }
    return { owner, deviceId };
  });
}

/**
 * Quem é o dono do banco aberto, visto por quem vai entrar. `same`: o mesmo aluno; o envio continua.
 * `other`: o banco guarda registros de outra conta; a tela pergunta antes de `wipe()`. `empty`: o banco não tem dono.
 */
export async function ownerOnLogin(store: LocalStore, userId: string): Promise<'same' | 'other' | 'empty'> {
  const owner = await store.get(SYNC_KEYS.owner);
  if (owner === null) return 'empty';
  return owner === userId ? 'same' : 'other';
}

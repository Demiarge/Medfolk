import * as SecureStore from 'expo-secure-store';

// Pairing secrets live in the Android keystore-backed secure store, never in SQLite.
const keyFor = (deviceId: string) => `peer.${deviceId}`;

const cache = new Map<string, string>();

export async function loadSecrets(deviceIds: readonly string[]): Promise<void> {
  await Promise.all(
    deviceIds.map(async (id) => {
      const value = await SecureStore.getItemAsync(keyFor(id));
      if (value) cache.set(id, value);
      else cache.delete(id);
    }),
  );
}

export function secretFor(deviceId: string): string | null {
  return cache.get(deviceId) ?? null;
}

export async function saveSecret(deviceId: string, secret: string): Promise<void> {
  await SecureStore.setItemAsync(keyFor(deviceId), secret);
  cache.set(deviceId, secret);
}

export async function deleteSecret(deviceId: string): Promise<void> {
  cache.delete(deviceId);
  await SecureStore.deleteItemAsync(keyFor(deviceId));
}

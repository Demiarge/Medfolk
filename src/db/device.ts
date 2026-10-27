// Device id + name for sync, created on first launch, stored in app_settings.
import { eq } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';
import * as Device from 'expo-device';

import { db } from './client';
import { appSettings } from './schema';

export const DEVICE_ID_KEY = 'device.id';
export const DEVICE_NAME_KEY = 'device.name';

export type DeviceIdentity = { id: string; name: string };

async function readKey(key: string): Promise<string | undefined> {
  const rows = await db.select().from(appSettings).where(eq(appSettings.key, key));
  const raw = rows[0]?.value;
  if (raw === undefined) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'string' ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export async function ensureDeviceIdentity(): Promise<DeviceIdentity> {
  const existingId = await readKey(DEVICE_ID_KEY);
  const existingName = await readKey(DEVICE_NAME_KEY);
  if (existingId && existingName) return { id: existingId, name: existingName };

  const identity: DeviceIdentity = {
    id: existingId ?? randomUUID(),
    name: existingName ?? Device.deviceName ?? Device.modelName ?? 'Android phone',
  };
  await db
    .insert(appSettings)
    .values([
      { key: DEVICE_ID_KEY, value: JSON.stringify(identity.id) },
      { key: DEVICE_NAME_KEY, value: JSON.stringify(identity.name) },
    ])
    .onConflictDoNothing();
  return identity;
}

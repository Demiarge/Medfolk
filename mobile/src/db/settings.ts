import { db } from './client';
import { appSettings } from './schema';
import { isValidSetting, parseSettings, type SettingKey, type Settings } from './settings-model';

export async function loadSettings(): Promise<Settings> {
  const rows = await db.select().from(appSettings);
  return parseSettings(rows);
}

export async function saveSetting<K extends SettingKey>(key: K, value: Settings[K]): Promise<void> {
  if (!isValidSetting(key, value)) throw new Error(`Invalid value for setting ${key}`);
  const json = JSON.stringify(value);
  await db
    .insert(appSettings)
    .values({ key, value: json })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: json } });
}

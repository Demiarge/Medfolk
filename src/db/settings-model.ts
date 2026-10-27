import { APPEARANCES, type Appearance } from '@/domain/constants';

export type Settings = {
  appearance: Appearance;
  currency: string; // ISO 4217
  missedThresholdHours: number;
  snoozeMinutes: number;
  lowStockDays: number;
};

export type SettingKey = keyof Settings;

export const DEFAULT_SETTINGS: Settings = {
  appearance: 'system',
  currency: 'BDT',
  missedThresholdHours: 2,
  snoozeMinutes: 10,
  lowStockDays: 5,
};

const isIntInRange = (min: number, max: number) => (v: unknown) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

const validators: { [K in SettingKey]: (v: unknown) => v is Settings[K] } = {
  appearance: (v): v is Appearance => APPEARANCES.includes(v as Appearance),
  currency: (v): v is string => typeof v === 'string' && /^[A-Z]{3}$/.test(v),
  missedThresholdHours: (v): v is number => isIntInRange(1, 6)(v),
  snoozeMinutes: (v): v is number => isIntInRange(1, 60)(v),
  lowStockDays: (v): v is number => isIntInRange(0, 60)(v),
};

export function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(DEFAULT_SETTINGS, key);
}

export function isValidSetting<K extends SettingKey>(key: K, value: unknown): value is Settings[K] {
  return validators[key](value);
}

// Unknown keys are skipped and bad values fall back to defaults, so a corrupt
// row can't block startup.
export function parseSettings(rows: readonly { key: string; value: string }[]): Settings {
  const settings: Settings = { ...DEFAULT_SETTINGS };
  const target = settings as Record<SettingKey, unknown>;
  for (const { key, value } of rows) {
    if (!isSettingKey(key)) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      continue;
    }
    if (isValidSetting(key, parsed)) target[key] = parsed;
  }
  return settings;
}

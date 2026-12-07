import {
  APPEARANCES,
  DAY_SLOTS,
  DEFAULT_SLOT_MINUTES,
  type Appearance,
  type DaySlot,
} from '@/domain/constants';

export type CurrencyStyle = 'symbol' | 'text';

export type Settings = {
  appearance: Appearance;
  currency: string; // ISO 4217
  missedThresholdHours: number;
  snoozeMinutes: number;
  lowStockDays: number;
  /** Slot times given to new profiles. */
  defaultSlotMinutes: Record<DaySlot, number>;
  /** '৳65' or 'Tk 65'. */
  currencyStyle: CurrencyStyle;
  /** 'all' or a profile id; remembered between launches. */
  profileFilter: string;
  /** The Xiaomi Autostart hint on Today was dismissed. */
  autostartHintDone: boolean;
  /** 'all' or a profile id. */
  widgetProfile: string;
  appLock: boolean;
  appLockBiometric: boolean;
  /** Relay server for internet sync; '' = Wi-Fi only. */
  relayServer: string;
  /** The person typed or cleared the address; one from another phone never replaces it. */
  relayServerByUser: boolean;
};

export type SettingKey = keyof Settings;

export const DEFAULT_SETTINGS: Settings = {
  appearance: 'system',
  currency: 'BDT',
  missedThresholdHours: 2,
  snoozeMinutes: 10,
  lowStockDays: 5,
  defaultSlotMinutes: DEFAULT_SLOT_MINUTES,
  currencyStyle: 'symbol',
  profileFilter: 'all',
  autostartHintDone: false,
  widgetProfile: 'all',
  appLock: false,
  appLockBiometric: false,
  relayServer: '',
  relayServerByUser: false,
};

const isIntInRange = (min: number, max: number) => (v: unknown) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

const validators: { [K in SettingKey]: (v: unknown) => v is Settings[K] } = {
  appearance: (v): v is Appearance => APPEARANCES.includes(v as Appearance),
  currency: (v): v is string => typeof v === 'string' && /^[A-Z]{3}$/.test(v),
  missedThresholdHours: (v): v is number => isIntInRange(1, 6)(v),
  snoozeMinutes: (v): v is number => isIntInRange(1, 60)(v),
  lowStockDays: (v): v is number => isIntInRange(0, 60)(v),
  defaultSlotMinutes: (v): v is Record<DaySlot, number> =>
    typeof v === 'object' &&
    v !== null &&
    DAY_SLOTS.every((slot) => isIntInRange(0, 24 * 60 - 1)((v as Record<string, unknown>)[slot])),
  currencyStyle: (v): v is CurrencyStyle => v === 'symbol' || v === 'text',
  profileFilter: (v): v is string => typeof v === 'string' && v.length > 0,
  autostartHintDone: (v): v is boolean => typeof v === 'boolean',
  widgetProfile: (v): v is string => typeof v === 'string' && v.length > 0,
  appLock: (v): v is boolean => typeof v === 'boolean',
  appLockBiometric: (v): v is boolean => typeof v === 'boolean',
  relayServer: (v): v is string => typeof v === 'string' && v.length <= 300,
  relayServerByUser: (v): v is boolean => typeof v === 'boolean',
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

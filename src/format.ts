import { format } from 'date-fns';
import { getCalendars, useCalendars } from 'expo-localization';
import { useMemo } from 'react';

import type { DoseUnit, MedicineType, PackUnit } from '@/domain/constants';
import { addDays, localDateToDate, todayLocal, type LocalDate } from '@/domain/dates';
import { formatAmount } from '@/domain/dose';
import { currencyInfo, formatMoney, formatUnitPrice } from '@/domain/money';
import type { CurrencyStyle } from '@/db/settings-model';
import { useSettingsStore } from '@/state/settings-store';
import { strings } from '@/strings';

export function phoneUses24h(): boolean {
  return getCalendars()[0]?.uses24hourClock ?? false;
}

export function formatMinute(minuteOfDay: number, h24: boolean): string {
  const date = new Date(2000, 0, 1, 0, minuteOfDay);
  return format(date, h24 ? 'HH:mm' : 'h:mm a');
}

export function formatClock(ms: number, h24: boolean): string {
  return format(new Date(ms), h24 ? 'HH:mm' : 'h:mm a');
}

/** "Sat, 21 Nov" */
export function formatShortDate(date: LocalDate): string {
  return format(localDateToDate(date), 'EEE, d MMM');
}

/** "Saturday, 21 November" */
export function formatLongDate(date: LocalDate): string {
  return format(localDateToDate(date), 'EEEE, d MMMM');
}

/** "Today", "Tomorrow", "Yesterday" or "Sat, 21 Nov". */
export function formatRelativeDate(date: LocalDate, now: number = Date.now()): string {
  const today = todayLocal(now);
  if (date === today) return strings.common.today;
  if (date === addDays(today, 1)) return strings.common.tomorrow;
  if (date === addDays(today, -1)) return strings.common.yesterday;
  return formatShortDate(date);
}

export function formatAgo(ms: number, now: number = Date.now()): string {
  const minutes = Math.floor((now - ms) / 60_000);
  if (minutes < 1) return strings.ago.justNow;
  if (minutes < 60) return strings.ago.minutes(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return strings.ago.hours(hours);
  return strings.ago.days(Math.floor(hours / 24));
}

type DoseWordKey = keyof typeof strings.doseWords;

function doseWordKey(type: MedicineType, unit: DoseUnit): DoseWordKey {
  if (unit === 'piece') {
    if (type === 'tablet' || type === 'capsule' || type === 'injection') return type;
    return 'piece';
  }
  if (unit === 'use') {
    if (type === 'cream' || type === 'spray') return type;
    return 'use';
  }
  return unit;
}

/** "1 tablet", "½ tablet", "1½ tablets", "5 ml" */
export function doseText(type: MedicineType, unit: DoseUnit, amount: number): string {
  const [one, many] = strings.doseWords[doseWordKey(type, unit)];
  return `${formatAmount(amount)} ${amount > 1 ? many : one}`;
}

/** Just the unit word for an amount, for labels like "Tablets now". */
export function doseUnitWord(type: MedicineType, unit: DoseUnit, amount = 2): string {
  const [one, many] = strings.doseWords[doseWordKey(type, unit)];
  return amount > 1 ? many : one;
}

export function packText(size: number, unit: PackUnit): string {
  const [one, many] = strings.packUnits[unit];
  return `${formatAmount(size)} ${size > 1 ? many : one}`;
}

export function medicineTitle(med: { name: string; strength: string | null }): string {
  return med.strength ? `${med.name} ${med.strength}` : med.name;
}

export function currencySymbol(code: string, style: CurrencyStyle): string {
  const info = currencyInfo(code);
  return style === 'text' ? `${info.text} ` : info.symbol;
}

export type Formatters = {
  h24: boolean;
  time: (minuteOfDay: number) => string;
  clock: (ms: number) => string;
  money: (minor: number, currency?: string) => string;
  unitPrice: (paidMinor: number, packSize: number, currency?: string) => string;
  symbol: string;
};

/** Formatters bound to the phone's clock setting and the chosen currency. */
export function useFormatters(): Formatters {
  const calendars = useCalendars();
  const h24 = calendars[0]?.uses24hourClock ?? false;
  const currency = useSettingsStore((s) => s.settings.currency);
  const style = useSettingsStore((s) => s.settings.currencyStyle);
  return useMemo(() => {
    const symbolFor = (code?: string) => currencySymbol(code ?? currency, style);
    return {
      h24,
      time: (m) => formatMinute(m, h24),
      clock: (ms) => formatClock(ms, h24),
      money: (minor, code) => formatMoney(minor, symbolFor(code)),
      unitPrice: (paid, size, code) => formatUnitPrice(paid, size, symbolFor(code)),
      symbol: symbolFor(),
    };
  }, [h24, currency, style]);
}

export { spoken } from './spoken';

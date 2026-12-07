import type { PackUnit } from './constants';
import { latinDigits } from './text';

// Money is always integer minor units (poisha). All supported currencies use 2 decimals.
export type CurrencyInfo = { code: string; symbol: string; text: string };

export const CURRENCIES: readonly CurrencyInfo[] = [
  { code: 'BDT', symbol: '৳', text: 'Tk' },
  { code: 'INR', symbol: '₹', text: 'Rs' },
  { code: 'PKR', symbol: '₨', text: 'Rs' },
  { code: 'NPR', symbol: 'रू', text: 'Rs' },
  { code: 'USD', symbol: '$', text: 'USD' },
  { code: 'EUR', symbol: '€', text: 'EUR' },
  { code: 'GBP', symbol: '£', text: 'GBP' },
  { code: 'SAR', symbol: '﷼', text: 'SAR' },
  { code: 'AED', symbol: 'د.إ', text: 'AED' },
  { code: 'MYR', symbol: 'RM', text: 'RM' },
];

export function currencyInfo(code: string): CurrencyInfo {
  return CURRENCIES.find((c) => c.code === code) ?? { code, symbol: code, text: code };
}

/** "65", "65.5", "1,250.50", "৬৫" -> minor units. Null if it isn't a valid amount. */
export function parseMoney(input: string): number | null {
  const text = latinDigits(input).trim().replace(/,/g, '');
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number((match[2] ?? '').padEnd(2, '0') || 0);
  const total = major * 100 + minor;
  return Number.isSafeInteger(total) ? total : null;
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 6500 -> "৳65", 6550 -> "৳65.50". */
export function formatMoney(minor: number, symbol: string): string {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(Math.round(minor));
  const major = groupThousands(String(Math.floor(abs / 100)));
  const cents = abs % 100;
  return `${sign}${symbol}${major}${cents ? `.${String(cents).padStart(2, '0')}` : ''}`;
}

/** Price per unit in major units, 2 decimals: 6500 / 12 -> 5.42. */
export function unitPrice(paidMinor: number, packSize: number): number | null {
  if (!(packSize > 0)) return null;
  // +1e-9 so float noise like 0.4999999 still rounds half up
  return Math.round(paidMinor / packSize + 1e-9) / 100;
}

/** "৳5.42" — always 2 decimals. */
export function formatUnitPrice(paidMinor: number, packSize: number, symbol: string): string {
  const value = unitPrice(paidMinor, packSize);
  if (value == null) return '';
  const [whole, cents] = value.toFixed(2).split('.');
  return `${symbol}${groupThousands(whole ?? '0')}.${cents ?? '00'}`;
}

/** (printed − paid) ÷ printed × 100, 1 decimal. Null without a printed price. */
export function discountPercent(printedMinor: number | null, paidMinor: number): number | null {
  if (printedMinor == null || printedMinor <= 0) return null;
  const pct = ((printedMinor - paidMinor) / printedMinor) * 100;
  return Math.round(pct * 10) / 10;
}

export type PricedEntry = {
  id: string;
  pricePaidMinor: number;
  packSize: number;
  packUnit: PackUnit;
  deletedAt: number | null;
};

/** Lowest price per unit, compared only within the given pack unit. */
export function lowestPriced<T extends PricedEntry>(
  entries: readonly T[],
  unit: PackUnit,
): T | undefined {
  let best: T | undefined;
  let bestPrice = Infinity;
  for (const e of entries) {
    if (e.deletedAt != null || e.packUnit !== unit || !(e.packSize > 0)) continue;
    const price = e.pricePaidMinor / e.packSize;
    if (price < bestPrice) {
      best = e;
      bestPrice = price;
    }
  }
  return best;
}

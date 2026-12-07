import type { YearMonth } from './calendar';

export type SpendEntry = {
  medicineId: string;
  profileId: string;
  pricePaidMinor: number;
  printedPriceMinor: number | null;
  packsBought: number;
  purchasedOn: string; // 'YYYY-MM-DD'
  currency: string;
  deletedAt: number | null;
};

export type MedicineSpend = {
  medicineId: string;
  profileId: string;
  totalMinor: number;
  packs: number;
};

export type MonthSpending = {
  totalMinor: number;
  /** Printed minus paid, only where something was actually bought below the printed price. */
  savedMinor: number;
  byProfile: { profileId: string; totalMinor: number }[];
  byMedicine: MedicineSpend[];
  /** Entries this month in another currency; they aren't in the totals. */
  otherCurrency: number;
};

const monthKey = ({ year, month }: YearMonth) => `${year}-${String(month).padStart(2, '0')}`;

export function monthSpending(
  entries: readonly SpendEntry[],
  ym: YearMonth,
  currency: string,
): MonthSpending {
  const key = monthKey(ym);
  let totalMinor = 0;
  let savedMinor = 0;
  let otherCurrency = 0;
  const profiles = new Map<string, number>();
  const meds = new Map<string, MedicineSpend>();
  for (const e of entries) {
    if (e.deletedAt != null || e.packsBought <= 0 || !e.purchasedOn.startsWith(key)) continue;
    if (e.currency !== currency) {
      otherCurrency++;
      continue;
    }
    const spent = e.pricePaidMinor * e.packsBought;
    totalMinor += spent;
    if (e.printedPriceMinor != null && e.printedPriceMinor > e.pricePaidMinor) {
      savedMinor += (e.printedPriceMinor - e.pricePaidMinor) * e.packsBought;
    }
    profiles.set(e.profileId, (profiles.get(e.profileId) ?? 0) + spent);
    const m = meds.get(e.medicineId) ?? {
      medicineId: e.medicineId,
      profileId: e.profileId,
      totalMinor: 0,
      packs: 0,
    };
    m.totalMinor += spent;
    m.packs += e.packsBought;
    meds.set(e.medicineId, m);
  }
  return {
    totalMinor,
    savedMinor,
    byProfile: [...profiles.entries()]
      .map(([profileId, total]) => ({ profileId, totalMinor: total }))
      .sort((a, b) => b.totalMinor - a.totalMinor),
    byMedicine: [...meds.values()].sort((a, b) => b.totalMinor - a.totalMinor),
    otherCurrency,
  };
}

/** Months that have any purchase, newest first. */
export function spendingMonths(entries: readonly SpendEntry[]): YearMonth[] {
  const keys = new Set<string>();
  for (const e of entries) {
    if (e.deletedAt == null && e.packsBought > 0) keys.add(e.purchasedOn.slice(0, 7));
  }
  return [...keys]
    .sort()
    .reverse()
    .map((k) => ({ year: Number(k.slice(0, 4)), month: Number(k.slice(5, 7)) }));
}

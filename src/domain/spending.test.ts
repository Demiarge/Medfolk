import { monthSpending, spendingMonths, type SpendEntry } from './spending';

const e = (over: Partial<SpendEntry>): SpendEntry => ({
  medicineId: 'napa',
  profileId: 'father',
  pricePaidMinor: 6500,
  printedPriceMinor: 6800,
  packsBought: 1,
  purchasedOn: '2026-11-10',
  currency: 'BDT',
  deletedAt: null,
  ...over,
});

describe('monthly spending', () => {
  const entries = [
    e({}),
    e({ packsBought: 2, purchasedOn: '2026-11-20' }),
    e({ medicineId: 'seclo', profileId: 'mother', pricePaidMinor: 12000, printedPriceMinor: null }),
    e({ packsBought: 0 }), // price noted only
    e({ deletedAt: 5 }),
    e({ purchasedOn: '2026-10-31' }),
    e({ currency: 'USD' }),
    e({ printedPriceMinor: 6000 }), // paid above printed: no "saving"
  ];

  it('totals price x packs and discounts for the month', () => {
    const m = monthSpending(entries, { year: 2026, month: 11 }, 'BDT');
    expect(m.totalMinor).toBe(6500 * 3 + 12000 + 6500);
    expect(m.savedMinor).toBe(300 * 3);
    expect(m.otherCurrency).toBe(1);
  });

  it('groups by profile and medicine, biggest first', () => {
    const m = monthSpending(entries, { year: 2026, month: 11 }, 'BDT');
    expect(m.byProfile).toEqual([
      { profileId: 'father', totalMinor: 26000 },
      { profileId: 'mother', totalMinor: 12000 },
    ]);
    expect(m.byMedicine[0]).toEqual({
      medicineId: 'napa',
      profileId: 'father',
      totalMinor: 26000,
      packs: 4,
    });
  });

  it('is empty for a month without purchases', () => {
    const m = monthSpending(entries, { year: 2026, month: 9 }, 'BDT');
    expect(m).toEqual({
      totalMinor: 0,
      savedMinor: 0,
      byProfile: [],
      byMedicine: [],
      otherCurrency: 0,
    });
  });

  it('lists months with purchases, newest first', () => {
    expect(spendingMonths(entries)).toEqual([
      { year: 2026, month: 11 },
      { year: 2026, month: 10 },
    ]);
  });
});

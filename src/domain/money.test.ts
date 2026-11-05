import {
  currencyInfo,
  discountPercent,
  formatMoney,
  formatUnitPrice,
  lowestPriced,
  parseMoney,
  unitPrice,
  type PricedEntry,
} from './money';

describe('price math', () => {
  it('65 for 12 pieces is 5.42 each', () => {
    expect(unitPrice(6500, 12)).toBe(5.42);
    expect(formatUnitPrice(6500, 12, '৳')).toBe('৳5.42');
  });

  it('(68 - 65) / 68 is 4.4% off', () => {
    expect(discountPercent(6800, 6500)).toBe(4.4);
  });

  it('no printed price means no discount', () => {
    expect(discountPercent(null, 6500)).toBeNull();
    expect(discountPercent(0, 6500)).toBeNull();
  });

  it('paying more than printed is a negative discount, not an error', () => {
    expect(discountPercent(6500, 6800)).toBe(-4.6);
  });

  it('unit price needs a positive pack size', () => {
    expect(unitPrice(6500, 0)).toBeNull();
    expect(formatUnitPrice(6500, 0, '৳')).toBe('');
  });

  it('formats unit prices with exactly two decimals', () => {
    expect(formatUnitPrice(6000, 12, '৳')).toBe('৳5.00');
    expect(formatUnitPrice(123456, 1, '৳')).toBe('৳1,234.56');
    expect(formatUnitPrice(100, 3, '৳')).toBe('৳0.33');
  });
});

describe('parseMoney', () => {
  it('reads whole and decimal amounts into poisha', () => {
    expect(parseMoney('65')).toBe(6500);
    expect(parseMoney('65.5')).toBe(6550);
    expect(parseMoney('65.50')).toBe(6550);
    expect(parseMoney(' 1,250.05 ')).toBe(125005);
    expect(parseMoney('0')).toBe(0);
  });

  it('reads Bangla digits', () => {
    expect(parseMoney('৬৫')).toBe(6500);
  });

  it('rejects anything else', () => {
    for (const bad of ['', '.', '65.', '6.555', '-5', 'abc', '1e3', '65,5.0.0']) {
      expect(parseMoney(bad)).toBeNull();
    }
  });
});

describe('formatMoney', () => {
  it('shows whole amounts without decimals and others with two', () => {
    expect(formatMoney(6500, '৳')).toBe('৳65');
    expect(formatMoney(6550, '৳')).toBe('৳65.50');
    expect(formatMoney(6505, 'Tk ')).toBe('Tk 65.05');
    expect(formatMoney(125000, '৳')).toBe('৳1,250');
    expect(formatMoney(-12000, '৳')).toBe('-৳120');
  });

  it('knows the Taka symbol and its text fallback', () => {
    expect(currencyInfo('BDT')).toEqual({ code: 'BDT', symbol: '৳', text: 'Tk' });
  });
});

describe('lowestPriced', () => {
  const entry = (id: string, paid: number, size: number, extra: Partial<PricedEntry> = {}) => ({
    id,
    pricePaidMinor: paid,
    packSize: size,
    packUnit: 'piece' as const,
    deletedAt: null,
    ...extra,
  });

  it('picks the lowest price per unit, not per pack', () => {
    const entries = [entry('a', 7200, 12), entry('b', 6500, 12), entry('c', 11000, 20)];
    expect(lowestPriced(entries, 'piece')?.id).toBe('b');
  });

  it('ignores deleted entries and other units', () => {
    const entries = [
      entry('a', 100, 12, { deletedAt: 1 }),
      entry('b', 100, 1, { packUnit: 'bottle' }),
      entry('c', 6500, 12),
    ];
    expect(lowestPriced(entries, 'piece')?.id).toBe('c');
  });

  it('is undefined with nothing to compare', () => {
    expect(lowestPriced([], 'piece')).toBeUndefined();
  });
});

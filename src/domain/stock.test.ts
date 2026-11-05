import { dailyAmount } from './dose';
import { currentStock, daysLeft, stockLevel, stockReceived } from './stock';

const base = { qty: 18, countedAt: 1000 };

describe('stock', () => {
  it('"1 + 0 + 1" uses 2 pieces a day, so 18 pieces last 9 days', () => {
    const perDay = dailyAmount([1, 0, 1]);
    expect(perDay).toBe(2);
    expect(daysLeft(currentStock(base, [], []), perDay)).toBe(9);
  });

  it('half tablets: "½ + 0 + ½" makes 18 pieces last 18 days', () => {
    expect(daysLeft(18, dailyAmount([0.5, 0, 0.5]))).toBe(18);
  });

  it('subtracts taken doses after the count, and undo (tombstone) adds them back', () => {
    const taken = [
      { amount: 1, takenAt: 2000, status: 'taken', deletedAt: null },
      { amount: 1, takenAt: 3000, status: 'taken', deletedAt: null },
    ];
    expect(currentStock(base, [], taken)).toBe(16);
    const undone = [taken[0]!, { ...taken[1]!, deletedAt: 4000 }];
    expect(currentStock(base, [], undone)).toBe(17);
  });

  it('ignores doses taken before the count and skipped doses', () => {
    const logs = [
      { amount: 1, takenAt: 500, status: 'taken', deletedAt: null },
      { amount: 1, takenAt: null, status: 'skipped', deletedAt: null },
    ];
    expect(currentStock(base, [], logs)).toBe(18);
  });

  it('adds purchases made after the count', () => {
    const purchases = [
      { stockAdded: 12, createdAt: 500, deletedAt: null },
      { stockAdded: 12, createdAt: 1500, deletedAt: null },
      { stockAdded: 24, createdAt: 1600, deletedAt: 1700 },
    ];
    expect(currentStock(base, purchases, [])).toBe(30);
    expect(stockReceived(base, purchases)).toBe(30);
  });

  it('two phones marking different doses both count (no lost update)', () => {
    const fromA = { amount: 1, takenAt: 2000, status: 'taken', deletedAt: null };
    const fromB = { amount: 1, takenAt: 2001, status: 'taken', deletedAt: null };
    expect(currentStock(base, [], [fromA, fromB])).toBe(16);
  });

  it('is null when stock is not tracked', () => {
    expect(currentStock({ qty: null, countedAt: null }, [], [])).toBeNull();
    expect(daysLeft(null, 2)).toBeNull();
  });

  it('has no days estimate without a schedule', () => {
    expect(daysLeft(10, 0)).toBeNull();
  });

  it('levels: empty at 0, low at the threshold, ok above', () => {
    expect(stockLevel(0, 0, 5)).toBe('empty');
    expect(stockLevel(-1, 0, 5)).toBe('empty');
    expect(stockLevel(10, 5, 5)).toBe('low');
    expect(stockLevel(12, 6, 5)).toBe('ok');
    expect(stockLevel(12, null, 5)).toBe('ok');
    expect(stockLevel(null, null, 5)).toBeNull();
  });
});

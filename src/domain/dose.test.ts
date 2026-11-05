import { dailyAmount, doseId, formatAmount, formatPattern, parseAmount, stepAmount } from './dose';

describe('dose formatting', () => {
  it('shows halves the way prescriptions do', () => {
    expect(formatAmount(0)).toBe('0');
    expect(formatAmount(0.5)).toBe('½');
    expect(formatAmount(1)).toBe('1');
    expect(formatAmount(1.5)).toBe('1½');
    expect(formatAmount(2.2)).toBe('2.2');
  });

  it('formats the pattern as morning + noon + night', () => {
    expect(formatPattern({ morning: 1, noon: 0, night: 1 })).toBe('1 + 0 + 1');
    expect(formatPattern({ morning: 0.5, noon: 0, night: 0.5 })).toBe('½ + 0 + ½');
  });

  it('adds up a day', () => {
    expect(dailyAmount([1, 0, 1])).toBe(2);
    expect(dailyAmount([0.5, 0.5, 0.5])).toBe(1.5);
  });
});

describe('dose stepper', () => {
  it('steps tablets in halves and never below zero', () => {
    expect(stepAmount(0, 1, 'piece')).toBe(0.5);
    expect(stepAmount(1.5, 1, 'piece')).toBe(2);
    expect(stepAmount(0.5, -1, 'piece')).toBe(0);
    expect(stepAmount(0, -1, 'piece')).toBe(0);
  });

  it('steps ml and drops by one and snaps typed values to the grid', () => {
    expect(stepAmount(5, 1, 'ml')).toBe(6);
    expect(stepAmount(2.5, 1, 'ml')).toBe(3);
    expect(stepAmount(2.5, -1, 'ml')).toBe(2);
    expect(stepAmount(2, 1, 'drop')).toBe(3);
  });

  it('parses typed amounts, halves and Bangla digits', () => {
    expect(parseAmount('1.5')).toBe(1.5);
    expect(parseAmount('½')).toBe(0.5);
    expect(parseAmount('1½')).toBe(1.5);
    expect(parseAmount('৫')).toBe(5);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('-1')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
  });
});

describe('dose ids', () => {
  it('are deterministic per medicine, date and slot', () => {
    expect(doseId('m1', '2026-11-21', 'morning')).toBe('m1|2026-11-21|morning');
    expect(doseId('m1', '2026-11-21', 'morning')).toBe(doseId('m1', '2026-11-21', 'morning'));
    expect(doseId('m1', '2026-11-21', 'morning')).not.toBe(doseId('m1', '2026-11-21', 'night'));
  });
});

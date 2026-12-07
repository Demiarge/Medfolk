import { uniqueName, latinDigits, normalizeName, pharmacyId } from './text';

describe('text helpers', () => {
  it('converts Bangla digits', () => {
    expect(latinDigits('১২৩.৫০')).toBe('123.50');
  });

  it('gives the same pharmacy id for the same name typed differently', () => {
    expect(pharmacyId(' Rahman  Pharmacy ')).toBe(pharmacyId('rahman pharmacy'));
    expect(normalizeName(' Rahman  Pharmacy ')).toBe('Rahman Pharmacy');
  });

  it('numbers a name that is already taken', () => {
    expect(uniqueName('Father', ['Mother'])).toBe('Father');
    expect(uniqueName('Father', ['father', 'Me'])).toBe('Father 2');
    expect(uniqueName('Father', ['Father', 'Father 2'])).toBe('Father 3');
  });
});

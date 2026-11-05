import { initial, latinDigits, nextProfileColor, normalizeName, pharmacyId } from './text';

describe('text helpers', () => {
  it('takes the first letter for avatars, Bangla included', () => {
    expect(initial('abbu')).toBe('A');
    expect(initial('  Ammu')).toBe('A');
    expect(initial('আব্বু')).toBe('আ');
    expect(initial('')).toBe('?');
  });

  it('converts Bangla digits', () => {
    expect(latinDigits('১২৩.৫০')).toBe('123.50');
  });

  it('gives the same pharmacy id for the same name typed differently', () => {
    expect(pharmacyId(' Rahman  Pharmacy ')).toBe(pharmacyId('rahman pharmacy'));
    expect(normalizeName(' Rahman  Pharmacy ')).toBe('Rahman Pharmacy');
  });

  it('assigns profile colors in order and cycles after six', () => {
    expect(nextProfileColor([])).toBe('sky');
    expect(nextProfileColor(['sky'])).toBe('pink');
    expect(nextProfileColor(['pink'])).toBe('sky');
    expect(nextProfileColor(['sky', 'pink', 'teal', 'violet', 'orange', 'sand'])).toBe('sky');
  });
});

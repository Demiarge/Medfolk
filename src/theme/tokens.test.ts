import { typeScale } from './tokens';

describe('readability rules', () => {
  it('never goes below 14 and keeps body text at 18', () => {
    for (const token of Object.values(typeScale)) expect(token.fontSize).toBeGreaterThanOrEqual(14);
    expect(typeScale['body-lg'].fontSize).toBe(18);
  });

  it('keeps line height at about 1.4x or more for text styles (Bangla needs room)', () => {
    for (const [name, token] of Object.entries(typeScale)) {
      if (name.startsWith('number-')) continue;
      expect(token.lineHeight / token.fontSize).toBeGreaterThanOrEqual(1.39);
    }
  });

  it('never uses negative letter spacing', () => {
    for (const token of Object.values(typeScale))
      expect(token.letterSpacing).toBeGreaterThanOrEqual(0);
  });
});

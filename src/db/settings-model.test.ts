import { DEFAULT_SETTINGS, isValidSetting, parseSettings } from './settings-model';

describe('parseSettings', () => {
  it('returns defaults when nothing is stored', () => {
    expect(parseSettings([])).toEqual(DEFAULT_SETTINGS);
  });

  it('reads stored JSON values', () => {
    const settings = parseSettings([
      { key: 'appearance', value: '"dark"' },
      { key: 'missedThresholdHours', value: '4' },
    ]);
    expect(settings.appearance).toBe('dark');
    expect(settings.missedThresholdHours).toBe(4);
    expect(settings.currency).toBe('BDT');
  });

  it('ignores unknown keys, bad JSON and out-of-range values', () => {
    const settings = parseSettings([
      { key: 'device.id', value: '"abc"' },
      { key: 'appearance', value: 'not json' },
      { key: 'missedThresholdHours', value: '9' },
      { key: 'lowStockDays', value: '2.5' },
      { key: 'currency', value: '"taka"' },
    ]);
    expect(settings).toEqual(DEFAULT_SETTINGS);
  });

  it('has the expected defaults', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      missedThresholdHours: 2,
      snoozeMinutes: 10,
      lowStockDays: 5,
      currency: 'BDT',
      appearance: 'system',
    });
  });

  it('allows a missed threshold of 1 to 6 hours only', () => {
    expect(isValidSetting('missedThresholdHours', 1)).toBe(true);
    expect(isValidSetting('missedThresholdHours', 6)).toBe(true);
    expect(isValidSetting('missedThresholdHours', 0)).toBe(false);
    expect(isValidSetting('missedThresholdHours', 7)).toBe(false);
  });
});

import { advance, INITIAL_CLOCK, parseClock, serializeClock } from './clock';

describe('write clock', () => {
  it('advances the HLC and the local sequence together', () => {
    const first = advance(INITIAL_CLOCK, 1_000);
    const second = advance(first.state, 1_000);
    expect(first.stamp).toEqual({ updatedAt: '000000000001000-00000', localSeq: 1 });
    expect(second.stamp).toEqual({ updatedAt: '000000000001000-00001', localSeq: 2 });
  });

  it('round-trips through app_settings values', () => {
    const { state } = advance(advance(INITIAL_CLOCK, 5_000).state, 4_000);
    const stored = serializeClock(state);
    expect(parseClock(stored.hlc, stored.seq)).toEqual(state);
  });

  it('starts from zero on missing or corrupt values', () => {
    expect(parseClock(undefined, undefined)).toEqual(INITIAL_CLOCK);
    expect(parseClock('not json', '"x"')).toEqual(INITIAL_CLOCK);
    expect(parseClock('"bad"', '-3')).toEqual(INITIAL_CLOCK);
  });
});

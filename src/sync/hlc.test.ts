import {
  compareHlc,
  compareVersions,
  formatHlc,
  HLC_ZERO,
  isHlc,
  parseHlc,
  receive,
  tick,
  type Hlc,
} from './hlc';

const T = 1_763_712_000_000; // 2025-11-21T08:00:00Z

describe('HLC text form', () => {
  it('formats with fixed width and parses back', () => {
    const hlc: Hlc = { wallMs: T, counter: 3 };
    const text = formatHlc(hlc);
    expect(text).toBe('001763712000000-00003');
    expect(parseHlc(text)).toEqual(hlc);
    expect(isHlc(text)).toBe(true);
  });

  it('rejects malformed text and out-of-range values', () => {
    expect(() => parseHlc('1763712000000-3')).toThrow();
    expect(isHlc('nope')).toBe(false);
    expect(() => formatHlc({ wallMs: -1, counter: 0 })).toThrow(RangeError);
    expect(() => formatHlc({ wallMs: T, counter: 100_000 })).toThrow(RangeError);
    expect(() => formatHlc({ wallMs: 1.5, counter: 0 })).toThrow(RangeError);
  });

  it('orders text the same way as the values', () => {
    const values: Hlc[] = [
      { wallMs: T, counter: 0 },
      { wallMs: T, counter: 9 },
      { wallMs: T, counter: 10 },
      { wallMs: T + 1, counter: 0 },
      { wallMs: 9_999_999_999_999, counter: 0 },
    ];
    const texts = values.map(formatHlc);
    expect([...texts].sort()).toEqual(texts);
    for (let i = 1; i < values.length; i++) {
      expect(compareHlc(values[i - 1]!, values[i]!)).toBe(-1);
    }
  });
});

describe('tick (local change)', () => {
  it('uses the wall clock when it moved forward', () => {
    expect(tick({ wallMs: T, counter: 7 }, T + 5)).toEqual({ wallMs: T + 5, counter: 0 });
  });

  it('increments the counter within the same ms', () => {
    expect(tick({ wallMs: T, counter: 7 }, T)).toEqual({ wallMs: T, counter: 8 });
  });

  it('never goes backward when the phone clock jumps back', () => {
    const last: Hlc = { wallMs: T, counter: 2 };
    const next = tick(last, T - 60 * 60 * 1000);
    expect(next).toEqual({ wallMs: T, counter: 3 });
    expect(compareHlc(next, last)).toBe(1);
  });

  it('rolls into the next ms when the counter is full', () => {
    expect(tick({ wallMs: T, counter: 99_999 }, T)).toEqual({ wallMs: T + 1, counter: 0 });
  });

  it('is strictly increasing over many calls with a frozen clock', () => {
    let clock: Hlc = HLC_ZERO;
    let previous = formatHlc(clock);
    for (let i = 0; i < 1000; i++) {
      clock = tick(clock, T);
      const text = formatHlc(clock);
      expect(text > previous).toBe(true);
      previous = text;
    }
  });
});

describe('receive (remote timestamp)', () => {
  it('moves forward to a newer remote time', () => {
    const next = receive({ wallMs: T, counter: 0 }, { wallMs: T + 1000, counter: 4 }, T + 10);
    expect(next).toEqual({ wallMs: T + 1000, counter: 5 });
  });

  it('keeps local time when the remote is older', () => {
    const next = receive({ wallMs: T + 50, counter: 2 }, { wallMs: T, counter: 9 }, T);
    expect(next).toEqual({ wallMs: T + 50, counter: 3 });
  });

  it('uses the wall clock when it is ahead of both', () => {
    const next = receive({ wallMs: T, counter: 2 }, { wallMs: T + 1, counter: 9 }, T + 100);
    expect(next).toEqual({ wallMs: T + 100, counter: 0 });
  });

  it('takes the larger counter when local and remote share the ms', () => {
    const next = receive({ wallMs: T, counter: 2 }, { wallMs: T, counter: 9 }, T - 5);
    expect(next).toEqual({ wallMs: T, counter: 10 });
  });

  it('result is after both inputs', () => {
    const cases: [Hlc, Hlc, number][] = [
      [{ wallMs: T, counter: 0 }, { wallMs: T, counter: 0 }, T],
      [{ wallMs: T + 9, counter: 1 }, { wallMs: T, counter: 5 }, T - 1000],
      [{ wallMs: T, counter: 5 }, { wallMs: T + 9, counter: 1 }, T - 1000],
    ];
    for (const [local, remote, now] of cases) {
      const next = receive(local, remote, now);
      expect(compareHlc(next, local)).toBe(1);
      expect(compareHlc(next, remote)).toBe(1);
    }
  });

  it('a local change after receiving sorts after the remote change', () => {
    const remote: Hlc = { wallMs: T + 60_000, counter: 0 }; // other phone's clock is 1 min ahead
    const seen = receive({ wallMs: T, counter: 0 }, remote, T);
    const local = tick(seen, T + 1);
    expect(compareHlc(local, remote)).toBe(1);
  });
});

describe('compareVersions', () => {
  const a = formatHlc({ wallMs: T, counter: 1 });
  const b = formatHlc({ wallMs: T, counter: 2 });

  it('newer HLC wins regardless of device id', () => {
    expect(
      compareVersions({ updatedAt: b, updatedBy: 'aaa' }, { updatedAt: a, updatedBy: 'zzz' }),
    ).toBe(1);
  });

  it('breaks ties by device id', () => {
    expect(
      compareVersions({ updatedAt: a, updatedBy: 'zzz' }, { updatedAt: a, updatedBy: 'aaa' }),
    ).toBe(1);
    expect(
      compareVersions({ updatedAt: a, updatedBy: 'aaa' }, { updatedAt: a, updatedBy: 'zzz' }),
    ).toBe(-1);
  });

  it('is zero for the same version', () => {
    expect(
      compareVersions({ updatedAt: a, updatedBy: 'd1' }, { updatedAt: a, updatedBy: 'd1' }),
    ).toBe(0);
  });
});

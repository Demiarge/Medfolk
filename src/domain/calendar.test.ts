import {
  dayStatus,
  daysInMonth,
  medicineEvents,
  monthGrid,
  shiftMonth,
  visibleDots,
  weekdayOrder,
} from './calendar';

describe('month grid', () => {
  it('starts on the right weekday (November 2026 begins on a Sunday)', () => {
    const sundayFirst = monthGrid({ year: 2026, month: 11 }, 0);
    expect(sundayFirst[0]![0]).toBe('2026-11-01');
    const saturdayFirst = monthGrid({ year: 2026, month: 11 }, 6);
    expect(saturdayFirst[0]).toEqual([
      null,
      '2026-11-01',
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
      '2026-11-05',
      '2026-11-06',
    ]);
  });

  it('pads the last week and covers every day', () => {
    const weeks = monthGrid({ year: 2026, month: 2 }, 1);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks.flat().filter(Boolean)).toHaveLength(28);
  });

  it('handles leap years and month shifts across years', () => {
    expect(daysInMonth({ year: 2028, month: 2 })).toBe(29);
    expect(shiftMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
  });

  it('orders weekday labels from the first weekday', () => {
    expect(weekdayOrder(6)).toEqual([6, 0, 1, 2, 3, 4, 5]);
  });
});

describe('day status', () => {
  it('summarises a day', () => {
    expect(dayStatus([])).toBe('none');
    expect(dayStatus(['taken', 'missed'])).toBe('missed');
    expect(dayStatus(['taken', 'taken'])).toBe('taken');
    expect(dayStatus(['taken', 'upcoming'])).toBe('planned');
    expect(dayStatus(['taken', 'skipped'])).toBe('partial');
  });

  it('caps dots at three', () => {
    expect(visibleDots([1, 2, 3])).toEqual({ shown: [1, 2, 3], more: 0 });
    expect(visibleDots([1, 2, 3, 4, 5])).toEqual({ shown: [1, 2], more: 3 });
  });
});

describe('medicine events', () => {
  const med = {
    id: 'm1',
    profileId: 'p1',
    asNeeded: false,
    courseStartDate: '2026-11-15',
    courseDays: 10 as number | null,
    pausedAt: null,
    deletedAt: null,
  };

  it('adds course ends and refill dates inside the range', () => {
    const events = medicineEvents(
      [med],
      new Map([['m1', 3]]),
      '2026-11-21',
      '2026-11-01',
      '2026-11-30',
    );
    expect(events).toEqual([
      { kind: 'courseEnd', date: '2026-11-24', profileId: 'p1', medicineId: 'm1' },
      { kind: 'refill', date: '2026-11-24', profileId: 'p1', medicineId: 'm1' },
    ]);
  });

  it('skips refills after the course ends, and paused or as-needed medicines', () => {
    expect(
      medicineEvents([med], new Map([['m1', 9]]), '2026-11-21', '2026-11-01', '2026-11-30'),
    ).toHaveLength(1);
    expect(
      medicineEvents(
        [{ ...med, pausedAt: 1 }],
        new Map(),
        '2026-11-21',
        '2026-11-01',
        '2026-11-30',
      ),
    ).toEqual([]);
    expect(
      medicineEvents(
        [{ ...med, asNeeded: true }],
        new Map(),
        '2026-11-21',
        '2026-11-01',
        '2026-11-30',
      ),
    ).toEqual([]);
  });

  it('gives ongoing medicines a refill date only', () => {
    const events = medicineEvents(
      [{ ...med, courseDays: null }],
      new Map([['m1', 40]]),
      '2026-11-21',
      '2026-11-01',
      '2026-12-31',
    );
    expect(events).toEqual([
      { kind: 'refill', date: '2026-12-31', profileId: 'p1', medicineId: 'm1' },
    ]);
  });
});

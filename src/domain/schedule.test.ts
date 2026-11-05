/**
 * @jest-environment node
 */
import * as timezoneMock from 'timezone-mock';

import { courseDay, courseEndDate, isCourseActiveOn, isCourseFinished } from './course';
import { addDays, atLocal, diffDays, isLocalDate, toLocalDate, weekday } from './dates';
import { planReminders, reminderKey } from './reminders';
import {
  dosesForDate,
  doseState,
  type ScheduleMedicine,
  type ScheduleSlot,
  type SlotTimes,
} from './schedule';

// Jest copies process.env per test file, so setting TZ there never reaches the clock.
// timezone-mock swaps in a Date for the zone instead. Etc/GMT-6 is UTC+6 (Dhaka).
const DHAKA = 'Etc/GMT-6';
const NEW_YORK = 'US/Eastern';
afterEach(() => timezoneMock.unregister());

const HOUR = 60 * 60 * 1000;

function med(overrides: Partial<ScheduleMedicine> = {}): ScheduleMedicine {
  return {
    id: 'm1',
    profileId: 'p1',
    asNeeded: false,
    courseStartDate: '2026-11-20',
    courseDays: 7,
    pausedAt: null,
    deletedAt: null,
    createdAt: 0,
    ...overrides,
  };
}

const slots: ScheduleSlot[] = [
  {
    id: 'm1:morning',
    medicineId: 'm1',
    slot: 'morning',
    minuteOfDay: null,
    amount: 1,
    deletedAt: null,
  },
  { id: 'm1:noon', medicineId: 'm1', slot: 'noon', minuteOfDay: null, amount: 0, deletedAt: null },
  {
    id: 'm1:night',
    medicineId: 'm1',
    slot: 'night',
    minuteOfDay: null,
    amount: 1,
    deletedAt: null,
  },
];
const times: SlotTimes = { p1: { morning: 8 * 60, noon: 14 * 60, night: 21 * 60 } };

describe('course', () => {
  const course = { startDate: '2026-11-20', days: 7 };

  it('counts days from the start date, day 1 being the start', () => {
    expect(courseDay(course, '2026-11-20')).toBe(1);
    expect(courseDay(course, '2026-11-22')).toBe(3);
    expect(courseEndDate(course)).toBe('2026-11-26');
  });

  it('is active from start to end inclusive', () => {
    expect(isCourseActiveOn(course, '2026-11-19')).toBe(false);
    expect(isCourseActiveOn(course, '2026-11-20')).toBe(true);
    expect(isCourseActiveOn(course, '2026-11-26')).toBe(true);
    expect(isCourseActiveOn(course, '2026-11-27')).toBe(false);
    expect(isCourseFinished(course, '2026-11-26')).toBe(false);
    expect(isCourseFinished(course, '2026-11-27')).toBe(true);
  });

  it('ongoing courses never end', () => {
    const ongoing = { startDate: '2026-11-20', days: null };
    expect(courseEndDate(ongoing)).toBeNull();
    expect(isCourseActiveOn(ongoing, '2030-01-01')).toBe(true);
    expect(isCourseFinished(ongoing, '2030-01-01')).toBe(false);
  });

  it('counts across month and year ends', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(diffDays('2028-02-28', '2028-03-01')).toBe(2);
    expect(isLocalDate('2026-02-30')).toBe(false);
    expect(weekday('2026-11-21')).toBe(6);
  });
});

describe('dosesForDate', () => {
  it('schedules each non-zero slot at the profile slot time', () => {
    timezoneMock.register(DHAKA);
    const doses = dosesForDate('2026-11-21', [med()], slots, times);
    expect(doses.map((d) => [d.slotKey, d.minuteOfDay, d.amount])).toEqual([
      ['morning', 480, 1],
      ['night', 1260, 1],
    ]);
    expect(doses[0]!.id).toBe('m1|2026-11-21|morning');
    expect(new Date(doses[0]!.at).getHours()).toBe(8);
  });

  it('respects the course window', () => {
    expect(dosesForDate('2026-11-19', [med()], slots, times)).toHaveLength(0);
    expect(dosesForDate('2026-11-26', [med()], slots, times)).toHaveLength(2);
    expect(dosesForDate('2026-11-27', [med()], slots, times)).toHaveLength(0);
  });

  it('skips deleted, as-needed and deleted-slot doses', () => {
    expect(dosesForDate('2026-11-21', [med({ deletedAt: 1 })], slots, times)).toHaveLength(0);
    expect(dosesForDate('2026-11-21', [med({ asNeeded: true })], slots, times)).toHaveLength(0);
    const deletedNight = slots.map((s) => (s.slot === 'night' ? { ...s, deletedAt: 1 } : s));
    expect(dosesForDate('2026-11-21', [med()], deletedNight, times)).toHaveLength(1);
  });

  it('stops at the pause and ignores doses before the medicine existed', () => {
    const noon = atLocal('2026-11-21', 12 * 60);
    expect(dosesForDate('2026-11-21', [med({ pausedAt: noon })], slots, times)).toHaveLength(1);
    const keys = dosesForDate('2026-11-21', [med({ createdAt: noon })], slots, times).map(
      (d) => d.slotKey,
    );
    expect(keys).toEqual(['night']);
  });

  it('falls back to default slot times for a profile without its own', () => {
    const doses = dosesForDate('2026-11-21', [med({ profileId: 'p9' })], slots, {});
    expect(doses.map((d) => d.minuteOfDay)).toEqual([480, 1260]);
  });

  it('keys custom times by their slot id', () => {
    const custom: ScheduleSlot = {
      id: 'c1',
      medicineId: 'm1',
      slot: 'custom',
      minuteOfDay: 16 * 60,
      amount: 2,
      deletedAt: null,
    };
    const doses = dosesForDate('2026-11-21', [med()], [...slots, custom], times);
    expect(doses.map((d) => d.slotKey)).toEqual(['morning', 'c1', 'night']);
  });
});

describe('due and missed', () => {
  const at = 1_000_000_000_000;
  const twoHours = 2 * HOUR;

  it('is upcoming before the time, due until the threshold, then missed', () => {
    expect(doseState(at, undefined, at - 60_000, twoHours)).toBe('upcoming');
    expect(doseState(at, undefined, at, twoHours)).toBe('due');
    expect(doseState(at, undefined, at + twoHours - 1, twoHours)).toBe('due');
    expect(doseState(at, undefined, at + twoHours, twoHours)).toBe('missed');
  });

  it('honors a different threshold setting', () => {
    expect(doseState(at, undefined, at + 3 * HOUR, 6 * HOUR)).toBe('due');
    expect(doseState(at, undefined, at + 3 * HOUR, 1 * HOUR)).toBe('missed');
  });

  it('a stored log wins; an undone (tombstoned) log does not', () => {
    expect(doseState(at, { status: 'taken', deletedAt: null }, at + 5 * HOUR, twoHours)).toBe(
      'taken',
    );
    expect(doseState(at, { status: 'skipped', deletedAt: null }, at, twoHours)).toBe('skipped');
    expect(doseState(at, { status: 'taken', deletedAt: 5 }, at + 5 * HOUR, twoHours)).toBe(
      'missed',
    );
  });
});

describe('timezone changes', () => {
  it('keeps the same dose ids and local times when the phone changes timezone', () => {
    timezoneMock.register(DHAKA);
    const dhaka = dosesForDate('2026-11-21', [med()], slots, times);
    timezoneMock.register(NEW_YORK);
    const newYork = dosesForDate('2026-11-21', [med()], slots, times);

    expect(newYork.map((d) => d.id)).toEqual(dhaka.map((d) => d.id));
    expect(newYork.map((d) => new Date(d.at).getHours())).toEqual([8, 21]);
    expect(newYork[0]!.at).not.toBe(dhaka[0]!.at);
  });

  it('counts course days correctly across a daylight-saving change', () => {
    timezoneMock.register(NEW_YORK);
    // DST ends 2026-11-01 in New York: that day has 25 hours.
    const course = { startDate: '2026-10-31', days: 3 };
    expect(courseDay(course, '2026-11-02')).toBe(3);
    expect(courseEndDate(course)).toBe('2026-11-02');
    expect(new Date(atLocal('2026-11-01', 8 * 60)).getHours()).toBe(8);
    expect(toLocalDate(new Date(atLocal('2026-11-01', 23 * 60 + 30)))).toBe('2026-11-01');
  });

  it('reads "today" in the current timezone', () => {
    const instant = Date.UTC(2026, 10, 21, 20, 0); // 21 Nov 20:00 UTC
    timezoneMock.register(DHAKA); // UTC+6 -> already 22 Nov
    expect(toLocalDate(new Date(instant))).toBe('2026-11-22');
    timezoneMock.register(NEW_YORK);
    expect(toLocalDate(new Date(instant))).toBe('2026-11-21');
  });
});

describe('planReminders', () => {
  const p2Med = med({ id: 'm2', profileId: 'p2' });
  const p2Slots: ScheduleSlot[] = [
    {
      id: 'm2:morning',
      medicineId: 'm2',
      slot: 'morning',
      minuteOfDay: null,
      amount: 1,
      deletedAt: null,
    },
  ];
  const sameTimeMed = med({ id: 'm3' });
  const sameTimeSlots: ScheduleSlot[] = [
    {
      id: 'm3:morning',
      medicineId: 'm3',
      slot: 'morning',
      minuteOfDay: null,
      amount: 2,
      deletedAt: null,
    },
  ];

  it('makes one reminder per profile per time, only for profiles reminding on this phone', () => {
    timezoneMock.register(DHAKA);
    const plan = planReminders({
      now: atLocal('2026-11-21', 0),
      today: '2026-11-21',
      days: 1,
      profileIds: new Set(['p1']),
      medicines: [med(), p2Med, sameTimeMed],
      slots: [...slots, ...p2Slots, ...sameTimeSlots],
      slotTimes: times,
      logged: new Set(),
    });
    expect(plan.map((r) => r.key)).toEqual([
      reminderKey('p1', '2026-11-21', 480),
      reminderKey('p1', '2026-11-21', 1260),
    ]);
    expect(plan[0]!.doses.map((d) => d.medicineId)).toEqual(['m1', 'm3']);
  });

  it('skips past times and doses already logged, and looks ahead the given days', () => {
    timezoneMock.register(DHAKA);
    const plan = planReminders({
      now: atLocal('2026-11-21', 9 * 60),
      today: '2026-11-21',
      days: 3,
      profileIds: new Set(['p1']),
      medicines: [med()],
      slots,
      slotTimes: times,
      logged: new Set(['m1|2026-11-21|night']),
    });
    expect(plan.map((r) => `${r.date} ${r.minuteOfDay}`)).toEqual([
      '2026-11-22 480',
      '2026-11-22 1260',
      '2026-11-23 480',
      '2026-11-23 1260',
    ]);
  });

  it('stops at the course end and at a pause', () => {
    timezoneMock.register(DHAKA);
    const plan = planReminders({
      now: atLocal('2026-11-25', 0),
      today: '2026-11-25',
      days: 5,
      profileIds: new Set(['p1']),
      medicines: [med({ pausedAt: atLocal('2026-11-26', 12 * 60) })],
      slots,
      slotTimes: times,
      logged: new Set(),
    });
    expect(plan.map((r) => `${r.date} ${r.minuteOfDay}`)).toEqual([
      '2026-11-25 480',
      '2026-11-25 1260',
      '2026-11-26 480',
    ]);
  });
});

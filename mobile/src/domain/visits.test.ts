import * as timezoneMock from 'timezone-mock';

import { atLocal } from './dates';
import {
  calendarAlarmMinutes,
  daysUntil,
  parseOffsets,
  revisitDate,
  serializeOffsets,
  visitReminders,
  visitsForToday,
  visitStartsAt,
  type VisitLike,
} from './visits';

afterEach(() => timezoneMock.unregister());

const visit = (over: Partial<VisitLike> = {}): VisitLike => ({
  id: 'v1',
  profileId: 'p1',
  kind: 'revisit',
  visitDate: '2026-12-07',
  visitMinute: null,
  reminderOffsetsDays: '[1,0]',
  reminderMinute: 9 * 60,
  doneAt: null,
  deletedAt: null,
  ...over,
});

describe('revisit dates', () => {
  it('counts quick picks from the issue date, across months and years', () => {
    expect(revisitDate('2026-11-22', 15)).toBe('2026-12-07');
    expect(revisitDate('2026-12-25', 10)).toBe('2027-01-04');
    expect(revisitDate('2028-02-20', 10)).toBe('2028-03-01'); // leap year
    expect(daysUntil('2026-11-22', '2026-12-07')).toBe(15);
    expect(daysUntil('2026-11-22', '2026-11-20')).toBe(-2);
  });

  it('keeps offsets clean', () => {
    expect(parseOffsets('[0,1,1,4]')).toEqual([4, 1, 0]);
    expect(parseOffsets('[-1, 2.5, 99, 2]')).toEqual([2]);
    expect(parseOffsets('garbage')).toEqual([1, 0]);
    expect(serializeOffsets([0, 2, 0])).toBe('[2,0]');
  });
});

describe('revisit reminders', () => {
  it('fires at the reminder time on each chosen day, for a visit with no time', () => {
    timezoneMock.register('Etc/GMT-6' as never);
    const r = visitReminders(visit({ reminderOffsetsDays: '[4,1,0]' }), 0, Number.MAX_SAFE_INTEGER);
    expect(r.map((x) => [x.offset, new Date(x.at).toISOString()])).toEqual([
      [4, '2026-12-03T03:00:00.000Z'], // 9:00 in Dhaka
      [1, '2026-12-06T03:00:00.000Z'],
      [0, '2026-12-07T03:00:00.000Z'],
    ]);
  });

  it('moves a same-day reminder before a visit that starts earlier', () => {
    timezoneMock.register('UTC');
    const early = visit({ visitMinute: 8 * 60 + 30, reminderOffsetsDays: '[0]' });
    expect(visitReminders(early, 0, Infinity)[0]!.at).toBe(atLocal('2026-12-07', 6 * 60 + 30));
    const late = visit({ visitMinute: 10 * 60, reminderOffsetsDays: '[0]' });
    expect(visitReminders(late, 0, Infinity)[0]!.at).toBe(atLocal('2026-12-07', 9 * 60));
    expect(visitStartsAt('2026-12-07', 10 * 60)).toBe(atLocal('2026-12-07', 10 * 60));
    expect(visitStartsAt('2026-12-07', null)).toBe(atLocal('2026-12-07', 0));
  });

  it('stays on the same local day when the phone changes time zone', () => {
    timezoneMock.register('Etc/GMT-6' as never);
    const dhaka = visitReminders(visit({ reminderOffsetsDays: '[1]' }), 0, Infinity)[0]!;
    timezoneMock.unregister();
    timezoneMock.register('UTC');
    const london = visitReminders(visit({ reminderOffsetsDays: '[1]' }), 0, Infinity)[0]!;
    expect(new Date(dhaka.at).getUTCHours() + 6).toBe(9);
    expect(new Date(london.at).getUTCHours()).toBe(9);
    expect(new Date(london.at).getUTCDate()).toBe(6);
  });

  it('skips past, done and deleted visits, and keeps to the window', () => {
    timezoneMock.register('UTC');
    const from = atLocal('2026-12-06', 12 * 60);
    expect(visitReminders(visit(), from, Infinity).map((r) => r.offset)).toEqual([0]);
    expect(visitReminders(visit({ doneAt: 1 }), 0, Infinity)).toEqual([]);
    expect(visitReminders(visit({ deletedAt: 1 }), 0, Infinity)).toEqual([]);
    expect(visitReminders(visit(), 0, atLocal('2026-12-06', 10 * 60)).length).toBe(1);
  });
});

describe('Today visit cards', () => {
  it('shows visits within three days and revisits that passed unhandled', () => {
    const list = [
      visit({ id: 'soon', visitDate: '2026-11-24' }),
      visit({ id: 'later', visitDate: '2026-11-30' }),
      visit({ id: 'passed', visitDate: '2026-11-20' }),
      visit({ id: 'passedVisit', kind: 'visit', visitDate: '2026-11-20' }),
      visit({ id: 'done', visitDate: '2026-11-20', doneAt: 5 }),
      visit({ id: 'today', visitDate: '2026-11-22', visitMinute: 600 }),
    ];
    const { soon, passed } = visitsForToday(list, '2026-11-22');
    expect(soon.map((v) => v.id)).toEqual(['today', 'soon']);
    expect(passed.map((v) => v.id)).toEqual(['passed']);
  });
});

describe('phone calendar alerts', () => {
  it('turns reminder days into minutes before the event', () => {
    // 10:00 visit, reminders at 9:00 one day before and the same day
    expect(
      calendarAlarmMinutes({ visitMinute: 600, reminderOffsetsDays: '[1,0]', reminderMinute: 540 }),
    ).toEqual([1500, 60]);
    // same-day reminder time after the visit: 2 h before instead
    expect(
      calendarAlarmMinutes({ visitMinute: 480, reminderOffsetsDays: '[0]', reminderMinute: 540 }),
    ).toEqual([120]);
  });

  it('gives all-day visits their day-before alerts only', () => {
    expect(
      calendarAlarmMinutes({
        visitMinute: null,
        reminderOffsetsDays: '[4,1,0]',
        reminderMinute: 540,
      }),
    ).toEqual([5220, 900]);
  });
});

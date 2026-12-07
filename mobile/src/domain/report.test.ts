import * as timezoneMock from 'timezone-mock';

import { atLocal } from './dates';
import { escapeHtml, doseHistory, historySummary } from './report';

beforeAll(() => timezoneMock.register('UTC'));
afterAll(() => timezoneMock.unregister());

const med = {
  id: 'm1',
  profileId: 'p1',
  asNeeded: false,
  courseStartDate: '2026-11-01',
  courseDays: null,
  pausedAt: null,
  deletedAt: null,
  createdAt: 0,
};
const slots = [
  {
    id: 'm1:morning',
    medicineId: 'm1',
    slot: 'morning' as const,
    minuteOfDay: null,
    amount: 1,
    deletedAt: null,
  },
  {
    id: 'm1:night',
    medicineId: 'm1',
    slot: 'night' as const,
    minuteOfDay: null,
    amount: 1,
    deletedAt: null,
  },
];
const slotTimes = { p1: { morning: 8 * 60, night: 21 * 60 } };

describe('dose history', () => {
  it('lists taken, skipped and missed doses, leaving out ones still to come', () => {
    const logs = new Map([
      ['m1|2026-11-20|morning', { status: 'taken' as const, deletedAt: null }],
      ['m1|2026-11-20|night', { status: 'skipped' as const, deletedAt: null }],
    ]);
    const rows = doseHistory({
      medicines: [med],
      slots,
      slotTimes,
      logs,
      from: '2026-11-20',
      to: '2026-11-22',
      now: atLocal('2026-11-22', 12 * 60),
      missedAfterMs: 2 * 60 * 60 * 1000,
    });
    expect(rows.map((r) => `${r.date} ${r.minuteOfDay} ${r.state}`)).toEqual([
      '2026-11-20 480 taken',
      '2026-11-20 1260 skipped',
      '2026-11-21 480 missed',
      '2026-11-21 1260 missed',
      '2026-11-22 480 missed',
    ]);
    expect(historySummary(rows)).toEqual({ taken: 1, skipped: 1, missed: 3 });
  });

  it('escapes text for HTML', () => {
    expect(escapeHtml(`<b>"A&B's"</b>`)).toBe('&lt;b&gt;&quot;A&amp;B&#39;s&quot;&lt;/b&gt;');
  });
});

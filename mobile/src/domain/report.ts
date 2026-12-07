import { addDays, type LocalDate } from './dates';
import {
  dosesForDate,
  doseState,
  type DoseLogLike,
  type ScheduleMedicine,
  type ScheduleSlot,
  type SlotTimes,
} from './schedule';

export type HistoryState = 'taken' | 'skipped' | 'missed';

export type HistoryRow = {
  id: string;
  date: LocalDate;
  minuteOfDay: number;
  at: number;
  medicineId: string;
  amount: number;
  state: HistoryState;
};

/** Scheduled doses from `from` to `to` (inclusive) that are settled: taken, skipped or missed. */
export function doseHistory(input: {
  medicines: readonly ScheduleMedicine[];
  slots: readonly ScheduleSlot[];
  slotTimes: SlotTimes;
  logs: ReadonlyMap<string, DoseLogLike>;
  from: LocalDate;
  to: LocalDate;
  now: number;
  missedAfterMs: number;
}): HistoryRow[] {
  const rows: HistoryRow[] = [];
  for (let date = input.from; date <= input.to; date = addDays(date, 1)) {
    for (const d of dosesForDate(date, input.medicines, input.slots, input.slotTimes)) {
      const state = doseState(d.at, input.logs.get(d.id), input.now, input.missedAfterMs);
      if (state === 'upcoming' || state === 'due') continue;
      rows.push({
        id: d.id,
        date,
        minuteOfDay: d.minuteOfDay,
        at: d.at,
        medicineId: d.medicineId,
        amount: d.amount,
        state,
      });
    }
  }
  return rows;
}

export function historySummary(rows: readonly HistoryRow[]): Record<HistoryState, number> {
  const out = { taken: 0, skipped: 0, missed: 0 };
  for (const r of rows) out[r.state]++;
  return out;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

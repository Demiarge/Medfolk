import { addDays, atLocal, diffDays, type LocalDate } from './dates';

/** Quick picks for "come back in N days", counted from the prescription's issue date. */
export const REVISIT_QUICK_DAYS = [7, 10, 15, 30] as const;
/** "Remind me" chips: days before the visit. */
export const REMINDER_OFFSET_CHOICES = [0, 1, 2, 4] as const;
export const DEFAULT_REMINDER_OFFSETS = [1, 0];
export const DEFAULT_REMINDER_MINUTE = 9 * 60;
export const MAX_OFFSET_DAYS = 60;
// A same-day reminder for a visit with a time goes this long before it at the latest.
const SAME_DAY_LEAD_MINUTES = 120;

export type VisitLike = {
  id: string;
  profileId: string;
  kind: 'visit' | 'revisit';
  visitDate: LocalDate;
  visitMinute: number | null;
  reminderOffsetsDays: string;
  reminderMinute: number;
  doneAt: number | null;
  deletedAt: number | null;
};

export function revisitDate(issuedOn: LocalDate, days: number): LocalDate {
  return addDays(issuedOn, days);
}

/** When the visit starts: its time, or the start of the day when it has none. */
export function visitStartsAt(date: LocalDate, minute: number | null): number {
  return atLocal(date, minute ?? 0);
}

/** Stored JSON -> unique offsets, largest first. Bad data falls back to the default. */
export function parseOffsets(json: string): number[] {
  try {
    const value: unknown = JSON.parse(json);
    if (!Array.isArray(value)) return [...DEFAULT_REMINDER_OFFSETS];
    const ok = value.filter(
      (n): n is number => Number.isInteger(n) && n >= 0 && n <= MAX_OFFSET_DAYS,
    );
    return [...new Set(ok)].sort((a, b) => b - a);
  } catch {
    return [...DEFAULT_REMINDER_OFFSETS];
  }
}

export function serializeOffsets(offsets: readonly number[]): string {
  return JSON.stringify([...new Set(offsets)].sort((a, b) => b - a));
}

export type VisitReminder = { visitId: string; offset: number; at: number };

/**
 * Reminder instants for one visit between `from` and `until`. Times are local wall
 * times on the reminder day, so a time-zone change never moves the date.
 */
export function visitReminders(visit: VisitLike, from: number, until: number): VisitReminder[] {
  if (visit.deletedAt != null || visit.doneAt != null || !visit.visitDate) return [];
  const out: VisitReminder[] = [];
  for (const offset of parseOffsets(visit.reminderOffsetsDays)) {
    let minute = visit.reminderMinute;
    if (offset === 0 && visit.visitMinute != null && minute >= visit.visitMinute) {
      minute = Math.max(0, visit.visitMinute - SAME_DAY_LEAD_MINUTES);
    }
    const at = atLocal(addDays(visit.visitDate, -offset), minute);
    if (at >= from && at <= until) out.push({ visitId: visit.id, offset, at });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Days from today to the visit: 0 today, 1 tomorrow, negative when it has passed. */
export function daysUntil(today: LocalDate, date: LocalDate): number {
  return diffDays(today, date);
}

/** Visits to show on Today: coming within `withinDays`, or revisits that passed unhandled. */
export function visitsForToday<T extends VisitLike>(
  visits: readonly T[],
  today: LocalDate,
  withinDays = 3,
): { soon: T[]; passed: T[] } {
  const soon: T[] = [];
  const passed: T[] = [];
  for (const v of visits) {
    if (v.deletedAt != null || v.doneAt != null || !v.visitDate) continue;
    const d = daysUntil(today, v.visitDate);
    if (d >= 0 && d <= withinDays) soon.push(v);
    else if (d < 0 && v.kind === 'revisit') passed.push(v);
  }
  const byDate = (a: T, b: T) =>
    a.visitDate.localeCompare(b.visitDate) || (a.visitMinute ?? 0) - (b.visitMinute ?? 0);
  return { soon: soon.sort(byDate), passed: passed.sort(byDate) };
}

/**
 * Phone-calendar / .ics alerts for a visit, as minutes before the event start. An untimed
 * visit is an all-day event starting at midnight, and calendars only alert before the start,
 * so its same-day reminder can't be expressed and is left out.
 */
export function calendarAlarmMinutes(
  visit: Pick<VisitLike, 'visitMinute' | 'reminderOffsetsDays' | 'reminderMinute'>,
): number[] {
  const out: number[] = [];
  for (const offset of parseOffsets(visit.reminderOffsetsDays)) {
    if (visit.visitMinute == null) {
      if (offset > 0) out.push(offset * 24 * 60 - visit.reminderMinute);
      continue;
    }
    if (offset === 0) {
      const lead = visit.visitMinute - visit.reminderMinute;
      out.push(lead > 0 ? lead : Math.min(SAME_DAY_LEAD_MINUTES, visit.visitMinute));
    } else {
      out.push(offset * 24 * 60 + visit.visitMinute - visit.reminderMinute);
    }
  }
  return [...new Set(out.filter((m) => m >= 0))].sort((a, b) => b - a);
}

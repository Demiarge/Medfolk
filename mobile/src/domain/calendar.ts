import { courseEndDate } from './course';
import { dailyAmount } from './dose';
import { daysLeft } from './stock';
import { addDays, type LocalDate } from './dates';
import type { DoseState } from './schedule';

export type YearMonth = { year: number; month: number }; // month 1-12

const pad = (n: number) => String(n).padStart(2, '0');

export function monthOf(date: LocalDate): YearMonth {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
}

export function shiftMonth({ year, month }: YearMonth, delta: number): YearMonth {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function daysInMonth({ year, month }: YearMonth): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function firstOfMonth({ year, month }: YearMonth): LocalDate {
  return `${year}-${pad(month)}-01`;
}

export function lastOfMonth(ym: YearMonth): LocalDate {
  return `${ym.year}-${pad(ym.month)}-${pad(daysInMonth(ym))}`;
}

/**
 * Weeks of the month, each 7 cells, null outside the month.
 * firstWeekday: 0 = Sunday ... 6 = Saturday (from the phone's locale).
 */
export function monthGrid(ym: YearMonth, firstWeekday: number): (LocalDate | null)[][] {
  const startDay = new Date(Date.UTC(ym.year, ym.month - 1, 1)).getUTCDay();
  const lead = (startDay - firstWeekday + 7) % 7;
  const count = daysInMonth(ym);
  const cells: (LocalDate | null)[] = Array.from({ length: lead }, () => null);
  const first = firstOfMonth(ym);
  for (let d = 0; d < count; d++) cells.push(addDays(first, d));
  while (cells.length % 7) cells.push(null);
  const weeks: (LocalDate | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Weekday numbers (0 = Sunday) in display order. */
export function weekdayOrder(firstWeekday: number): number[] {
  return Array.from({ length: 7 }, (_, i) => (firstWeekday + i) % 7);
}

export type DayStatus = 'none' | 'planned' | 'taken' | 'partial' | 'missed';

/**
 * One summary per day: missed wins, then all taken, then "partial" for a
 * finished day with skips, else planned (still to come).
 */
export function dayStatus(states: readonly DoseState[]): DayStatus {
  if (!states.length) return 'none';
  if (states.includes('missed')) return 'missed';
  if (states.every((s) => s === 'taken')) return 'taken';
  if (states.some((s) => s === 'upcoming' || s === 'due')) return 'planned';
  return 'partial';
}

/** Up to `max` dots; past that, max - 1 dots and a "+N". */
export function visibleDots<T>(items: readonly T[], max = 3): { shown: T[]; more: number } {
  if (items.length <= max) return { shown: [...items], more: 0 };
  return { shown: items.slice(0, max - 1), more: items.length - (max - 1) };
}

export type CalendarEvent =
  | { kind: 'courseEnd'; date: LocalDate; profileId: string; medicineId: string }
  | { kind: 'refill'; date: LocalDate; profileId: string; medicineId: string }
  | {
      kind: 'appointment';
      date: LocalDate;
      profileId: string;
      id: string;
      /** Minutes after midnight; null when the visit has no fixed time. */
      minute: number | null;
      visitKind: 'visit' | 'revisit';
      doctorId: string | null;
    };

type EventMedicine = {
  id: string;
  profileId: string;
  asNeeded: boolean;
  courseStartDate: LocalDate;
  courseDays: number | null;
  pausedAt: number | null;
  deletedAt: number | null;
};

export function medicineEvents(
  medicines: readonly EventMedicine[],
  daysLeft: ReadonlyMap<string, number>,
  today: LocalDate,
  from: LocalDate,
  to: LocalDate,
): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  for (const m of medicines) {
    if (m.deletedAt != null || m.pausedAt != null || m.asNeeded) continue;
    const end = courseEndDate({ startDate: m.courseStartDate, days: m.courseDays });
    if (end && end >= from && end <= to) {
      events.push({ kind: 'courseEnd', date: end, profileId: m.profileId, medicineId: m.id });
    }
    const left = daysLeft.get(m.id);
    if (left == null) continue;
    const refill = addDays(today, left);
    // Not after the course is over: there's nothing left to refill for.
    if (end && refill > end) continue;
    if (refill >= from && refill <= to) {
      events.push({ kind: 'refill', date: refill, profileId: m.profileId, medicineId: m.id });
    }
  }
  return events;
}

type StockMedicine = {
  id: string;
  asNeeded: boolean;
  stockQty: number | null;
  doseUnit: string;
};

/** Days of stock left per medicine, for scheduled medicines whose stock is tracked. */
export function daysLeftByMedicine(
  medicines: readonly StockMedicine[],
  slots: readonly { medicineId: string; amount: number; deletedAt: number | null }[],
  totals: ReadonlyMap<string, { added: number; taken: number }>,
): Map<string, number> {
  const left = new Map<string, number>();
  for (const m of medicines) {
    if (m.stockQty == null || m.doseUnit === 'use' || m.asNeeded) continue;
    const t = totals.get(m.id);
    const stock = m.stockQty + (t?.added ?? 0) - (t?.taken ?? 0);
    const perDay = dailyAmount(
      slots.filter((s) => s.medicineId === m.id && s.deletedAt == null).map((s) => s.amount),
    );
    const d = daysLeft(stock, perDay);
    if (d != null) left.set(m.id, d);
  }
  return left;
}

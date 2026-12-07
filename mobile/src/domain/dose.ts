import type { DaySlot, DoseUnit } from './constants';
import type { LocalDate } from './dates';
import { latinDigits } from './text';

/** Quantities are REAL in SQLite; keep them to 3 decimals so sums don't drift. */
export function roundQty(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Stepper increment per unit. Tablets go in halves. */
export function doseStep(unit: DoseUnit): number {
  return unit === 'piece' ? 0.5 : 1;
}

export function stepAmount(value: number, direction: 1 | -1, unit: DoseUnit): number {
  const step = doseStep(unit);
  // Snap to the step grid first, so a typed 2.3 steps to 2.5 / 2 rather than 2.8 / 1.8.
  const snapped =
    direction > 0 ? Math.floor(value / step + 1e-9) * step : Math.ceil(value / step - 1e-9) * step;
  return Math.max(0, roundQty(snapped + direction * step));
}

const FRACTIONS: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾' };

/** 0.5 -> "½", 1.5 -> "1½", 2 -> "2", 2.2 -> "2.2". */
export function formatAmount(n: number): string {
  const value = roundQty(n);
  const whole = Math.floor(value);
  const frac = roundQty(value - whole);
  if (frac === 0) return String(whole);
  const glyph = FRACTIONS[String(frac)];
  if (glyph) return whole === 0 ? glyph : `${whole}${glyph}`;
  return String(value);
}

/** The prescription form: "1 + 0 + 1". */
export function formatPattern(amounts: Record<DaySlot, number>): string {
  return [amounts.morning, amounts.noon, amounts.night].map(formatAmount).join(' + ');
}

export function dailyAmount(amounts: readonly number[]): number {
  return roundQty(amounts.reduce((sum, a) => sum + (a > 0 ? a : 0), 0));
}

/** Deterministic, so two phones marking the same dose write the same row. */
export function doseId(medicineId: string, date: LocalDate, slotKey: string): string {
  return `${medicineId}|${date}|${slotKey}`;
}

export function fixedSlotId(medicineId: string, slot: DaySlot): string {
  return `${medicineId}:${slot}`;
}

export function profileSlotId(profileId: string, slot: DaySlot): string {
  return `${profileId}:${slot}`;
}

/** Parses a typed amount ("1.5", "½", "1½", "২"). Returns null when it isn't a number >= 0. */
export function parseAmount(input: string): number | null {
  const text = latinDigits(input).trim();
  if (!text) return null;
  const glyph = /^(\d*)\s*([¼½¾])$/.exec(text);
  if (glyph) {
    const fraction = { '¼': 0.25, '½': 0.5, '¾': 0.75 }[glyph[2] as '¼' | '½' | '¾'];
    return roundQty(Number(glyph[1] || 0) + fraction);
  }
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  return roundQty(Number(text));
}

export const MIN_TIMES_PER_DAY = 2;
export const MAX_TIMES_PER_DAY = 12;
const ROUND_MINUTES = 5;

/**
 * "N times a day" from a first time: evenly spaced over 24 hours, rounded to 5 minutes,
 * listed from the first dose on (10:00, 16:00, 22:00, 04:00).
 */
export function evenlySpacedTimes(timesPerDay: number, firstMinute: number): number[] {
  const n = Math.min(MAX_TIMES_PER_DAY, Math.max(MIN_TIMES_PER_DAY, Math.round(timesPerDay)));
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const raw = firstMinute + (i * 24 * 60) / n;
    const rounded = Math.round(raw / ROUND_MINUTES) * ROUND_MINUTES;
    out.push(((rounded % 1440) + 1440) % 1440);
  }
  return out;
}

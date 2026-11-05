import { PROFILE_COLORS, type ProfileColor } from './constants';

const BENGALI_ZERO = 0x09e6;

/** Bangla keyboards type ০-৯; everything downstream expects 0-9. */
export function latinDigits(input: string): string {
  return input.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - BENGALI_ZERO));
}

/** First character of the name for the avatar. Works for Bangla too ("আব্বু" -> "আ"). */
export function initial(name: string): string {
  const first = Array.from(name.trim())[0] ?? '?';
  return first.toLocaleUpperCase();
}

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** Deterministic pharmacy id, so two phones typing the same name share one row. */
export function pharmacyId(name: string): string {
  return `pharmacy:${normalizeName(name).toLocaleLowerCase()}`;
}

/** Next unused color in order; once all six are used, keep cycling. */
export function nextProfileColor(used: readonly ProfileColor[]): ProfileColor {
  const free = PROFILE_COLORS.find((c) => !used.includes(c));
  return free ?? PROFILE_COLORS[used.length % PROFILE_COLORS.length]!;
}

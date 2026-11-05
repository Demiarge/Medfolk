// LocalDate = 'YYYY-MM-DD' in the phone's local time. Day math goes through
// UTC so DST shifts can't produce 23- or 25-hour "days".
export type LocalDate = string;

const DAY_MS = 24 * 60 * 60 * 1000;
const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

export function toLocalDate(date: Date): LocalDate {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayLocal(now: number = Date.now()): LocalDate {
  return toLocalDate(new Date(now));
}

export function parseLocalDate(value: LocalDate): { year: number; month: number; day: number } {
  const match = LOCAL_DATE.exec(value);
  if (!match) throw new Error(`Not a local date: "${value}"`);
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

export function isLocalDate(value: string): boolean {
  if (!LOCAL_DATE.test(value)) return false;
  const { year, month, day } = parseLocalDate(value);
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function utcDay(value: LocalDate): number {
  const { year, month, day } = parseLocalDate(value);
  return Date.UTC(year, month - 1, day) / DAY_MS;
}

function fromUtcDay(days: number): LocalDate {
  const d = new Date(days * DAY_MS);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function addDays(value: LocalDate, days: number): LocalDate {
  return fromUtcDay(utcDay(value) + days);
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function diffDays(from: LocalDate, to: LocalDate): number {
  return utcDay(to) - utcDay(from);
}

/** The instant of a wall-clock time on a local date, in the current timezone. */
export function atLocal(value: LocalDate, minuteOfDay: number): number {
  const { year, month, day } = parseLocalDate(value);
  return new Date(year, month - 1, day, 0, minuteOfDay).getTime();
}

export function localDateToDate(value: LocalDate): Date {
  return new Date(atLocal(value, 0));
}

export function minuteOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekday(value: LocalDate): number {
  return new Date(utcDay(value) * DAY_MS).getUTCDay();
}

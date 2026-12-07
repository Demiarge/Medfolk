// Hybrid logical clock. Serialized as "<15-digit ms>-<5-digit counter>",
// e.g. "001763712000000-00003", so string order == time order.

export type Hlc = {
  readonly wallMs: number;
  readonly counter: number;
};

const WALL_DIGITS = 15;
const COUNTER_DIGITS = 5;
const MAX_COUNTER = 10 ** COUNTER_DIGITS - 1;
const MAX_WALL = 10 ** WALL_DIGITS - 1;
const HLC_PATTERN = /^(\d{15})-(\d{5})$/;

export const HLC_ZERO: Hlc = { wallMs: 0, counter: 0 };

export function formatHlc(hlc: Hlc): string {
  if (!Number.isInteger(hlc.wallMs) || hlc.wallMs < 0 || hlc.wallMs > MAX_WALL) {
    throw new RangeError(`HLC wall time out of range: ${hlc.wallMs}`);
  }
  if (!Number.isInteger(hlc.counter) || hlc.counter < 0 || hlc.counter > MAX_COUNTER) {
    throw new RangeError(`HLC counter out of range: ${hlc.counter}`);
  }
  return `${String(hlc.wallMs).padStart(WALL_DIGITS, '0')}-${String(hlc.counter).padStart(COUNTER_DIGITS, '0')}`;
}

export function parseHlc(text: string): Hlc {
  const match = HLC_PATTERN.exec(text);
  if (!match) throw new Error(`Not an HLC timestamp: "${text}"`);
  return { wallMs: Number(match[1]), counter: Number(match[2]) };
}

export function isHlc(text: string): boolean {
  return HLC_PATTERN.test(text);
}

// Counter overflow rolls into the next ms.
function bump(wallMs: number, counter: number): Hlc {
  return counter >= MAX_COUNTER
    ? { wallMs: wallMs + 1, counter: 0 }
    : { wallMs, counter: counter + 1 };
}

// Local event. Never goes backward, even if the phone clock does.
export function tick(last: Hlc, nowMs: number): Hlc {
  const now = Math.floor(nowMs);
  if (now > last.wallMs) return { wallMs: now, counter: 0 };
  return bump(last.wallMs, last.counter);
}

// Remote event: move past it so our next write sorts after it.
export function receive(last: Hlc, remote: Hlc, nowMs: number): Hlc {
  const now = Math.floor(nowMs);
  const wallMs = Math.max(last.wallMs, remote.wallMs, now);
  if (wallMs === last.wallMs && wallMs === remote.wallMs) {
    return bump(wallMs, Math.max(last.counter, remote.counter));
  }
  if (wallMs === last.wallMs) return bump(wallMs, last.counter);
  if (wallMs === remote.wallMs) return bump(wallMs, remote.counter);
  return { wallMs, counter: 0 };
}

export function compareHlc(a: Hlc, b: Hlc): number {
  if (a.wallMs !== b.wallMs) return a.wallMs < b.wallMs ? -1 : 1;
  if (a.counter !== b.counter) return a.counter < b.counter ? -1 : 1;
  return 0;
}

export type RowVersion = {
  readonly updatedAt: string;
  readonly updatedBy: string;
};

// > 0 when a is newer. Equal HLCs fall back to device id so every phone agrees.
export function compareVersions(a: RowVersion, b: RowVersion): number {
  // fixed width, so plain string compare is enough
  if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? -1 : 1;
  if (a.updatedBy !== b.updatedBy) return a.updatedBy < b.updatedBy ? -1 : 1;
  return 0;
}

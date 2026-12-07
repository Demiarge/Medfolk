export type SentAlert = { id: string; at: number };

/**
 * Missed doses worth telling this phone about: missed within the window and not
 * already alerted. The window keeps a newly turned-on switch from replaying old misses.
 */
export function missedToAlert<T extends { id: string; at: number; state: string }>(
  doses: readonly T[],
  sent: readonly SentAlert[],
  now: number,
  windowMs: number,
): T[] {
  const done = new Set(sent.map((s) => s.id));
  return doses.filter((d) => d.state === 'missed' && d.at >= now - windowMs && !done.has(d.id));
}

/** Drops records older than anything that could still be alerted. */
export function pruneSent(sent: readonly SentAlert[], now: number, windowMs: number): SentAlert[] {
  return sent.filter((s) => s.at >= now - windowMs);
}

export function parseSent(raw: string | undefined): SentAlert[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value)
      ? value.filter(
          (v): v is SentAlert =>
            typeof v === 'object' &&
            v !== null &&
            typeof (v as SentAlert).id === 'string' &&
            typeof (v as SentAlert).at === 'number',
        )
      : [];
  } catch {
    return [];
  }
}

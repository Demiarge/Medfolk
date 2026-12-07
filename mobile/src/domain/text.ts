const BENGALI_ZERO = 0x09e6;

/** Bangla keyboards type ০-৯; everything downstream expects 0-9. */
export function latinDigits(input: string): string {
  return input.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - BENGALI_ZERO));
}

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** Deterministic pharmacy id, so two phones typing the same name share one row. */
export function pharmacyId(name: string): string {
  return `pharmacy:${normalizeName(name).toLocaleLowerCase()}`;
}

/** `base`, or "base 2", "base 3"… if a name like that is taken (ignoring case). */
export function uniqueName(base: string, taken: readonly string[]): string {
  const used = new Set(taken.map((t) => t.trim().toLowerCase()));
  if (!used.has(base.trim().toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} ${n}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

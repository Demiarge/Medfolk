import { compareVersions, isHlc, type RowVersion } from './hlc';
import type { WireRow } from './types';

/**
 * Last writer wins per row. A tombstone is just a newer version with deleted_at
 * set, so it wins only when it's newer; an edit after the delete brings it back.
 */
export function shouldApply(local: RowVersion | undefined, remote: RowVersion): boolean {
  return local == null || compareVersions(remote, local) > 0;
}

export function isValidWireRow(row: unknown): row is WireRow {
  if (!row || typeof row !== 'object') return false;
  const { t, r } = row as { t?: unknown; r?: unknown };
  if (typeof t !== 'string' || !r || typeof r !== 'object') return false;
  const { id, updatedAt, updatedBy } = r as Record<string, unknown>;
  return (
    typeof id === 'string' &&
    typeof updatedBy === 'string' &&
    typeof updatedAt === 'string' &&
    isHlc(updatedAt)
  );
}

export function maxUpdatedAt(rows: readonly WireRow[]): string | null {
  let max: string | null = null;
  for (const { r } of rows) if (max == null || r.updatedAt > max) max = r.updatedAt;
  return max;
}

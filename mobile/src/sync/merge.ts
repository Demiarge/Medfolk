import { compareVersions, isHlc, type RowVersion } from './hlc';
import type { WireRow } from './types';

type Versioned = RowVersion & { deletedAt?: unknown };

/**
 * Last writer wins per row. A tombstone is just a newer version with deleted_at
 * set, so it wins only when it's newer; an edit after the delete brings it back.
 *
 * One exception: "remove my copy" of a profile someone stopped sharing sets deleted_at
 * without a new version (so it never syncs anywhere). The same version arriving alive
 * can only mean the profile is shared again, so it comes back.
 */
export function shouldApply(local: Versioned | undefined, remote: Versioned): boolean {
  if (local == null) return true;
  const order = compareVersions(remote, local);
  if (order > 0) return true;
  return order === 0 && local.deletedAt != null && remote.deletedAt == null;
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

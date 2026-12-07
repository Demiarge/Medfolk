import { and, asc, eq, getTableColumns, gt, isNull, lte } from 'drizzle-orm';
import { Directory, File, Paths } from 'expo-file-system';

import { db } from '@/db/client';
import {
  photos,
  priceEntries,
  profileShares,
  relayPeers,
  SYNCED_TABLES,
  syncState,
  type SyncedTableName,
} from '@/db/schema';
import { dedupeReceivedProfile } from '@/db/repos/profiles';
import { currentDeviceId, notifyDataWritten, whileMerging, write } from '@/db/write';
import { photoFile, photosDirectory } from '@/features/photos';

import { maxUpdatedAt, shouldApply } from './merge';
import { Net } from './net';
import type { RelayPeerState, RelayStore } from './relay';
import {
  activeProfiles,
  allowedPharmacies,
  mayShare,
  type ShareChange,
  type ShareRow,
} from './sharing';
import type { ChangeBatch, WireRow } from './types';

type AnyTable = (typeof SYNCED_TABLES)[SyncedTableName];
type Scanned = { t: SyncedTableName; row: Record<string, unknown>; seq: number };

const COLUMNS = Object.fromEntries(
  Object.entries(SYNCED_TABLES).map(([name, table]) => [
    name,
    new Set(Object.keys(getTableColumns(table))),
  ]),
) as Record<SyncedTableName, Set<string>>;

function toWire(t: SyncedTableName, row: Record<string, unknown>): WireRow {
  const { localSeq: _local, ...rest } = row;
  return { t, r: rest as WireRow['r'] };
}

export function readShares(peerId?: string): ShareRow[] {
  const rows = peerId
    ? db.select().from(profileShares).where(eq(profileShares.peerId, peerId)).all()
    : db.select().from(profileShares).all();
  return rows as ShareRow[];
}

export function saveShareChange(change: ShareChange) {
  if (!change.upsert.length && !change.remove.length) return;
  db.transaction((tx) => {
    for (const r of change.remove) {
      tx.delete(profileShares)
        .where(and(eq(profileShares.profileId, r.profileId), eq(profileShares.peerId, r.peerId)))
        .run();
    }
    for (const r of change.upsert) {
      tx.insert(profileShares)
        .values(r)
        .onConflictDoUpdate({ target: [profileShares.profileId, profileShares.peerId], set: r })
        .run();
    }
  });
}

/** Up to `limit` rows across all synced tables in local_seq order, within (after, upTo]. */
function scan(after: number, upTo: number, limit: number): { page: Scanned[]; more: boolean } {
  const all: Scanned[] = [];
  for (const [t, table] of Object.entries(SYNCED_TABLES) as [SyncedTableName, AnyTable][]) {
    const rows = db
      .select()
      .from(table)
      .where(and(gt(table.localSeq, after), lte(table.localSeq, upTo)))
      .orderBy(asc(table.localSeq))
      .limit(limit + 1)
      .all() as Record<string, unknown>[];
    for (const row of rows) all.push({ t, row, seq: row.localSeq as number });
  }
  all.sort((a, b) => a.seq - b.seq);
  return { page: all.slice(0, limit), more: all.length > limit };
}

function pharmaciesFor(profiles: ReadonlySet<string>) {
  const prices = db
    .select({ profileId: priceEntries.profileId, pharmacyId: priceEntries.pharmacyId })
    .from(priceEntries)
    .all();
  return allowedPharmacies(prices, profiles);
}

function batch(
  peerId: string,
  after: number,
  upTo: number,
  limit: number,
  profiles: ReadonlySet<string>,
): ChangeBatch {
  const pharmacies = pharmaciesFor(profiles);
  const { page, more } = scan(after, upTo, limit);
  return {
    rows: page
      .filter((s) => mayShare(s.t, s.row, profiles, pharmacies, peerId))
      .map((s) => toWire(s.t, s.row)),
    lastSeq: page.length ? page[page.length - 1]!.seq : after,
    more,
  };
}

/** Chunks of files arriving through the relay, until the last one is in. */
export function relayPartsDirectory(): Directory {
  const dir = new Directory(Paths.document, 'relay-parts');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

function readSentSeq(peerId: string): number {
  return db.select().from(syncState).where(eq(syncState.peerId, peerId)).get()?.sentSeq ?? 0;
}

export function readRelayState(peerId: string): RelayPeerState | null {
  const row = db.select().from(relayPeers).where(eq(relayPeers.peerId, peerId)).get();
  if (!row) return null;
  try {
    return JSON.parse(row.state) as RelayPeerState;
  } catch {
    return null;
  }
}

function applyRows(peerId: string, rows: WireRow[]): { applied: number; ignored: number } {
  const active = activeProfiles(readShares(peerId));
  let ignored = 0;
  const allowed = rows.filter((row) => {
    const ok = mayShare(row.t, row.r, active, null);
    if (!ok) ignored++;
    return ok;
  });
  if (ignored && __DEV__) {
    console.warn(`sync: ignored ${ignored} rows of profiles not shared with ${peerId}`);
  }
  if (!allowed.length) return { applied: 0, ignored };
  const deletedFiles: string[] = [];
  const newProfiles: string[] = [];
  const applied = write((w) => {
    let count = 0;
    for (const { t, r } of allowed) {
      const table = SYNCED_TABLES[t] as AnyTable | undefined;
      if (!table) continue;
      const local = w.tx
        .select({
          updatedAt: table.updatedAt,
          updatedBy: table.updatedBy,
          deletedAt: table.deletedAt,
        })
        .from(table)
        .where(eq(table.id, r.id))
        .get();
      if (!shouldApply(local, r)) continue;
      // Only known columns: a newer phone may send fields this one doesn't have.
      const values: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(r)) {
        if (COLUMNS[t].has(key) && key !== 'localSeq') values[key] = value;
      }
      values.localSeq = w.nextSeq();
      const { id: _id, ...update } = values;
      w.tx
        .insert(table)
        .values(values as never)
        .onConflictDoUpdate({ target: table.id, set: update as never })
        .run();
      if (t === 'profiles' && local == null && r.deletedAt == null) newProfiles.push(r.id);
      if (t === 'photos' && r.deletedAt != null && typeof r.fileName === 'string') {
        deletedFiles.push(r.fileName);
      }
      count++;
    }
    const max = maxUpdatedAt(allowed);
    if (max) w.observe(max);
    return count;
  });
  for (const id of newProfiles) dedupeReceivedProfile(id);
  // A file deleted on the other phone goes here too.
  for (const name of deletedFiles) {
    const file = photoFile(name);
    if (file.exists) file.delete();
  }
  return { applied, ignored };
}

export function createSqliteStore(): RelayStore {
  return {
    deviceId: currentDeviceId(),

    changesSince(peerId, after, limit) {
      return batch(
        peerId,
        after,
        Number.MAX_SAFE_INTEGER,
        limit,
        activeProfiles(readShares(peerId)),
      );
    },

    backfillRows(peerId, profiles, afterSeq, upTo, limit) {
      return batch(peerId, afterSeq, upTo, limit, profiles);
    },

    apply(peerId, rows) {
      return whileMerging(() => applyRows(peerId, rows));
    },

    receivedSeq(peerId) {
      return (
        db.select().from(syncState).where(eq(syncState.peerId, peerId)).get()?.receivedSeq ?? 0
      );
    },

    setReceivedSeq(peerId, seq) {
      db.insert(syncState)
        .values({ peerId, receivedSeq: seq })
        .onConflictDoUpdate({ target: syncState.peerId, set: { receivedSeq: seq } })
        .run();
    },

    setSentSeq(peerId, seq) {
      db.insert(syncState)
        .values({ peerId, sentSeq: seq })
        .onConflictDoUpdate({ target: syncState.peerId, set: { sentSeq: seq } })
        .run();
    },

    shares: (peerId) => readShares(peerId),

    saveShares: saveShareChange,

    // Existence and size are enough here; the hash is checked when a file arrives.
    missingPhotos(peerId) {
      const active = activeProfiles(readShares(peerId));
      return db
        .select()
        .from(photos)
        .where(isNull(photos.deletedAt))
        .all()
        .filter((p) => active.has(p.profileId))
        .filter((p) => {
          const file = photoFile(p.fileName);
          return !file.exists || file.size !== p.byteSize;
        })
        .map((p) => p.id);
    },

    async readPhoto(peerId, id) {
      const row = db.select().from(photos).where(eq(photos.id, id)).get();
      if (!row || !activeProfiles(readShares(peerId)).has(row.profileId)) return null;
      const file = photoFile(row.fileName);
      return file.exists ? file.base64() : null;
    },

    async writePhoto(id, base64) {
      const row = db
        .select()
        .from(photos)
        .where(and(eq(photos.id, id), isNull(photos.deletedAt)))
        .get();
      if (!row) return false;
      const temp = new File(photosDirectory(), `${row.fileName}.part`);
      if (temp.exists) temp.delete();
      temp.writeSync(base64, { encoding: 'base64' });
      if ((await temp.digest('SHA-256')) !== row.sha256) {
        temp.delete();
        return false;
      }
      const target = photoFile(row.fileName);
      if (target.exists) target.delete();
      temp.moveSync(target);
      return true;
    },

    sentSeq: readSentSeq,

    relayState: readRelayState,

    saveRelayState(peerId, state) {
      const value = JSON.stringify(state);
      db.insert(relayPeers)
        .values({ peerId, state: value })
        .onConflictDoUpdate({ target: relayPeers.peerId, set: { state: value } })
        .run();
    },

    fileSource(peerId, id) {
      const row = db.select().from(photos).where(eq(photos.id, id)).get();
      if (!row || row.deletedAt != null) return null;
      if (!activeProfiles(readShares(peerId)).has(row.profileId)) return null;
      const file = photoFile(row.fileName);
      return file.exists ? { ref: file.uri, size: file.size } : null;
    },

    // `body` is the file the relay link wrote the chunk to.
    async saveFileChunk(id, index, total, body) {
      const parts = relayPartsDirectory();
      const part = (i: number) => new File(parts, `${id}.${i}`);
      const incoming = new File(body);
      if (!incoming.exists) return 'bad';
      const target = part(index);
      if (target.exists) target.delete();
      incoming.moveSync(target);
      const all = Array.from({ length: total }, (_, i) => part(i));
      if (!all.every((f) => f.exists)) return 'partial';
      const row = db
        .select()
        .from(photos)
        .where(and(eq(photos.id, id), isNull(photos.deletedAt)))
        .get();
      try {
        if (!row) return 'bad';
        const temp = new File(photosDirectory(), `${row.fileName}.part`);
        if (temp.exists) temp.delete();
        await Net.joinFiles(
          all.map((f) => f.uri),
          temp.uri,
        );
        if ((await temp.digest('SHA-256')) !== row.sha256) {
          temp.delete();
          return 'bad';
        }
        const file = photoFile(row.fileName);
        if (file.exists) file.delete();
        temp.moveSync(file);
        return 'done';
      } finally {
        for (const f of all) if (f.exists) f.delete();
      }
    },
  };
}

/**
 * "Remove my copy" after someone stopped sharing a profile: marks its rows deleted on
 * this phone only. No new version and no local_seq, so the deletes never sync anywhere;
 * if the profile is shared again, the other phone's rows bring it back (see merge.ts).
 */
export function removeProfileLocally(profileId: string) {
  const now = Date.now();
  db.transaction((tx) => {
    for (const [t, table] of Object.entries(SYNCED_TABLES) as [SyncedTableName, AnyTable][]) {
      if (t === 'pharmacies') continue;
      const column = t === 'profiles' ? table.id : (table as typeof photos).profileId;
      tx.update(table)
        .set({ deletedAt: now } as never)
        .where(and(eq(column, profileId), isNull(table.deletedAt)))
        .run();
    }
  });
  notifyDataWritten();
}

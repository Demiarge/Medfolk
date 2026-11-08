import { and, asc, eq, getTableColumns, gt, isNull } from 'drizzle-orm';
import { File } from 'expo-file-system';

import { db } from '@/db/client';
import { photos, SYNCED_TABLES, syncState, type SyncedTableName } from '@/db/schema';
import { currentDeviceId, write } from '@/db/write';
import { photoFile, photosDirectory } from '@/features/photos';

import { maxUpdatedAt, shouldApply } from './merge';
import type { SyncStore, WireRow } from './types';

type AnyTable = (typeof SYNCED_TABLES)[SyncedTableName];

function columnsOf(table: AnyTable): Set<string> {
  return new Set(Object.keys(getTableColumns(table)));
}

const COLUMNS = Object.fromEntries(
  Object.entries(SYNCED_TABLES).map(([name, table]) => [name, columnsOf(table)]),
) as Record<SyncedTableName, Set<string>>;

function toWire(t: SyncedTableName, row: Record<string, unknown>): WireRow {
  const { localSeq: _local, ...rest } = row;
  return { t, r: rest as WireRow['r'] };
}

export function createSqliteStore(): SyncStore {
  return {
    deviceId: currentDeviceId(),

    changesSince(after, limit) {
      const batch: { t: SyncedTableName; row: Record<string, unknown>; seq: number }[] = [];
      for (const [t, table] of Object.entries(SYNCED_TABLES) as [SyncedTableName, AnyTable][]) {
        const rows = db
          .select()
          .from(table)
          .where(gt(table.localSeq, after))
          .orderBy(asc(table.localSeq))
          .limit(limit)
          .all() as Record<string, unknown>[];
        for (const row of rows) batch.push({ t, row, seq: row.localSeq as number });
      }
      batch.sort((a, b) => a.seq - b.seq);
      const picked = batch.slice(0, limit);
      return {
        rows: picked.map(({ t, row }) => toWire(t, row)),
        lastSeq: picked.length ? picked[picked.length - 1]!.seq : after,
      };
    },

    apply(rows) {
      if (!rows.length) return 0;
      return write((w) => {
        let applied = 0;
        for (const { t, r } of rows) {
          const table = SYNCED_TABLES[t] as AnyTable | undefined;
          if (!table) continue;
          const local = w.tx
            .select({ updatedAt: table.updatedAt, updatedBy: table.updatedBy })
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
          applied++;
        }
        const max = maxUpdatedAt(rows);
        if (max) w.observe(max);
        return applied;
      });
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

    // Existence and size are enough here; the hash is checked when a file arrives.
    missingPhotos() {
      return db
        .select()
        .from(photos)
        .where(isNull(photos.deletedAt))
        .all()
        .filter((p) => {
          const file = photoFile(p.fileName);
          return !file.exists || file.size !== p.byteSize;
        })
        .map((p) => p.id);
    },

    async readPhoto(id) {
      const row = db.select().from(photos).where(eq(photos.id, id)).get();
      if (!row) return null;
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
      await temp.write(base64, { encoding: 'base64' });
      if ((await temp.digest('SHA-256')) !== row.sha256) {
        temp.delete();
        return false;
      }
      const target = photoFile(row.fileName);
      if (target.exists) target.delete();
      await temp.move(target);
      return true;
    },
  };
}

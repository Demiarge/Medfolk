import { inArray, sql } from 'drizzle-orm';

import {
  advance,
  CLOCK_HLC_KEY,
  CLOCK_SEQ_KEY,
  parseClock,
  serializeClock,
  type ClockState,
} from '@/sync/clock';
import { parseHlc, receive } from '@/sync/hlc';

import { db } from './client';
import { DEVICE_ID_KEY } from './device';
import { appSettings, SYNCED_TABLES } from './schema';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

let clock: ClockState | null = null;
let deviceId: string | null = null;
const listeners = new Set<() => void>();

/**
 * Loads the clock and device id. Safe to call more than once (the background
 * notification task runs in its own JS context and calls it too).
 */
export function initWriter(): void {
  if (clock && deviceId) return;
  const rows = db
    .select()
    .from(appSettings)
    .where(inArray(appSettings.key, [CLOCK_HLC_KEY, CLOCK_SEQ_KEY, DEVICE_ID_KEY]))
    .all();
  const value = (key: string) => rows.find((r) => r.key === key)?.value;
  const stored = parseClock(value(CLOCK_HLC_KEY), value(CLOCK_SEQ_KEY));

  // Never hand out a local_seq that's already in use (e.g. after a restore).
  let maxSeq = stored.seq;
  for (const table of Object.values(SYNCED_TABLES)) {
    const row = db
      .select({ max: sql<number | null>`max(${table.localSeq})` })
      .from(table)
      .get();
    maxSeq = Math.max(maxSeq, row?.max ?? 0);
  }
  clock = { hlc: stored.hlc, seq: maxSeq };

  const id = value(DEVICE_ID_KEY);
  deviceId = id ? (JSON.parse(id) as string) : null;
  if (!deviceId) throw new Error('Device id missing; run ensureDeviceIdentity first');
}

export type SyncMeta = { updatedAt: string; updatedBy: string; localSeq: number };
export type NewRowMeta = SyncMeta & { createdAt: number; deletedAt: null };

export class Writer {
  readonly now: number;
  private state: ClockState;

  constructor(
    readonly tx: Tx,
    start: ClockState,
    private readonly device: string,
  ) {
    this.now = Date.now();
    this.state = start;
  }

  /** Fresh sync columns for an update. Every row written gets its own local_seq. */
  meta(): SyncMeta {
    const next = advance(this.state, this.now);
    this.state = next.state;
    return { ...next.stamp, updatedBy: this.device };
  }

  /** Sync columns for a new (or revived) row. */
  created(): NewRowMeta {
    return { ...this.meta(), createdAt: this.now, deletedAt: null };
  }

  /** Sync columns for a soft delete. */
  deleted(): SyncMeta & { deletedAt: number } {
    return { ...this.meta(), deletedAt: this.now };
  }

  /** local_seq for a row merged from another phone; its HLC stays as received. */
  nextSeq(): number {
    this.state = { ...this.state, seq: this.state.seq + 1 };
    return this.state.seq;
  }

  /** Moves the clock past a remote HLC so later local edits sort after it. */
  observe(remoteHlc: string): void {
    this.state = { ...this.state, hlc: receive(this.state.hlc, parseHlc(remoteHlc), this.now) };
  }

  get clockState(): ClockState {
    return this.state;
  }
}

export function currentDeviceId(): string {
  initWriter();
  return deviceId!;
}

/** Runs synced writes in one transaction and persists the clock with them. */
export function write<T>(fn: (w: Writer) => T): T {
  initWriter();
  const result = db.transaction((tx) => {
    const w = new Writer(tx, clock!, deviceId!);
    const value = fn(w);
    const saved = serializeClock(w.clockState);
    for (const [key, v] of [
      [CLOCK_HLC_KEY, saved.hlc],
      [CLOCK_SEQ_KEY, saved.seq],
    ] as const) {
      tx.insert(appSettings)
        .values({ key, value: v })
        .onConflictDoUpdate({ target: appSettings.key, set: { value: v } })
        .run();
    }
    clock = w.clockState;
    return value;
  });
  notifyDataWritten();
  return result;
}

let merging = 0;

/** Rows merged from another phone: listeners can tell them from local edits. */
export function whileMerging<T>(fn: () => T): T {
  merging++;
  try {
    return fn();
  } finally {
    merging--;
  }
}

export const isMerging = () => merging > 0;

/** For local-only changes (device prefs) that should still trigger listeners. */
export function notifyDataWritten(): void {
  for (const listener of listeners) listener();
}

/** Called after every committed write; reminders use it to reschedule. */
export function onDataWritten(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

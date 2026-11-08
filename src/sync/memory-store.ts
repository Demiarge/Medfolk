import type { SyncedTableName } from '@/db/schema';

import { formatHlc, HLC_ZERO, parseHlc, receive, tick, type Hlc } from './hlc';
import { maxUpdatedAt, shouldApply } from './merge';
import type { SyncStore, WireRow } from './types';

type Stored = { row: WireRow['r']; seq: number };

/** A whole phone's synced data in memory. Used by tests and the sync simulator. */
export class MemoryStore implements SyncStore {
  private rows = new Map<string, Stored & { t: SyncedTableName }>();
  private seq = 0;
  private clock: Hlc = HLC_ZERO;
  private received = new Map<string, number>();
  private sentTo = new Map<string, number>();
  readonly files = new Map<string, string>();

  constructor(
    readonly deviceId: string,
    private now: () => number,
    private hash: (data: string) => string,
  ) {}

  edit(t: SyncedTableName, id: string, fields: Record<string, unknown>, deleted = false) {
    this.clock = tick(this.clock, this.now());
    const prev = this.rows.get(`${t}:${id}`)?.row;
    const row = {
      ...(prev ?? { createdAt: this.now() }),
      ...fields,
      id,
      updatedAt: formatHlc(this.clock),
      updatedBy: this.deviceId,
      deletedAt: deleted ? this.now() : null,
    };
    this.rows.set(`${t}:${id}`, { t, row, seq: ++this.seq });
  }

  get(t: SyncedTableName, id: string) {
    return this.rows.get(`${t}:${id}`)?.row;
  }

  count(t: SyncedTableName) {
    return [...this.rows.values()].filter((r) => r.t === t).length;
  }

  sentSeq(peerId: string) {
    return this.sentTo.get(peerId) ?? 0;
  }

  changesSince(after: number, limit: number) {
    const rows = [...this.rows.values()]
      .filter((r) => r.seq > after)
      .sort((a, b) => a.seq - b.seq)
      .slice(0, limit);
    return {
      rows: rows.map(({ t, row }) => ({ t, r: row })),
      lastSeq: rows.length ? rows[rows.length - 1]!.seq : after,
    };
  }

  apply(incoming: WireRow[]) {
    let applied = 0;
    for (const { t, r } of incoming) {
      const key = `${t}:${r.id}`;
      if (!shouldApply(this.rows.get(key)?.row, r)) continue;
      this.rows.set(key, { t, row: { ...r }, seq: ++this.seq });
      applied++;
    }
    const max = maxUpdatedAt(incoming);
    if (max) this.clock = receive(this.clock, parseHlc(max), this.now());
    return applied;
  }

  receivedSeq(peerId: string) {
    return this.received.get(peerId) ?? 0;
  }

  setReceivedSeq(peerId: string, seq: number) {
    this.received.set(peerId, seq);
  }

  setSentSeq(peerId: string, seq: number) {
    this.sentTo.set(peerId, seq);
  }

  missingPhotos() {
    return [...this.rows.values()]
      .filter((r) => r.t === 'photos' && r.row.deletedAt == null)
      .filter((r) => {
        const data = this.files.get(r.row.id);
        return data == null || this.hash(data) !== r.row.sha256;
      })
      .map((r) => r.row.id);
  }

  async readPhoto(id: string) {
    return this.files.get(id) ?? null;
  }

  async writePhoto(id: string, base64: string) {
    const row = this.get('photos', id);
    if (!row || this.hash(base64) !== row.sha256) return false;
    this.files.set(id, base64);
    return true;
  }
}

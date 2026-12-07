import type { SyncedTableName } from '@/db/schema';

import { formatHlc, HLC_ZERO, parseHlc, receive, tick, type Hlc } from './hlc';
import { maxUpdatedAt, shouldApply } from './merge';
import {
  activeProfiles,
  allowedPharmacies,
  applyChange,
  mayShare,
  rowProfileId,
  type ShareChange,
  type ShareRow,
} from './sharing';
import { afterRestore, type RelayPeerState, type RelayStore } from './relay';
import type { ChangeBatch, WireRow } from './types';

type Stored = { t: SyncedTableName; row: WireRow['r']; seq: number };

/**
 * A whole phone's synced data in memory, for tests. Rows other than profiles and
 * pharmacies default to profile 'p1' when a test doesn't say.
 */
export class MemoryStore implements RelayStore {
  private rows = new Map<string, Stored>();
  private seq = 0;
  private clock: Hlc = HLC_ZERO;
  private received = new Map<string, number>();
  private sentTo = new Map<string, number>();
  shareRows: ShareRow[] = [];
  readonly files = new Map<string, string>();
  private relay = new Map<string, string>();
  private chunks = new Map<string, string[]>();

  constructor(
    readonly deviceId: string,
    private now: () => number,
    private hash: (data: string) => string,
  ) {}

  edit(t: SyncedTableName, id: string, fields: Record<string, unknown>, deleted = false) {
    this.clock = tick(this.clock, this.now());
    const prev = this.rows.get(`${t}:${id}`)?.row;
    const base = t === 'profiles' || t === 'pharmacies' ? {} : { profileId: 'p1' };
    const row = {
      ...base,
      ...(prev ?? { createdAt: this.now() }),
      ...fields,
      id,
      updatedAt: formatHlc(this.clock),
      updatedBy: this.deviceId,
      deletedAt: deleted ? this.now() : null,
    };
    this.rows.set(`${t}:${id}`, { t, row, seq: ++this.seq });
  }

  /** "Remove my copy": deleted here only, no new version, so nothing syncs. */
  removeProfileLocally(profileId: string) {
    for (const stored of this.rows.values()) {
      if (rowProfileId(stored.t, stored.row) === profileId && stored.row.deletedAt == null) {
        stored.row = { ...stored.row, deletedAt: this.now() };
      }
    }
  }

  get(t: SyncedTableName, id: string) {
    return this.rows.get(`${t}:${id}`)?.row;
  }

  count(t: SyncedTableName, live = false) {
    return [...this.rows.values()].filter((r) => r.t === t && (!live || r.row.deletedAt == null))
      .length;
  }

  sentSeq(peerId: string) {
    return this.sentTo.get(peerId) ?? 0;
  }

  private filter(peerId: string) {
    const active = activeProfiles(this.shares(peerId));
    const prices = [...this.rows.values()].filter((r) => r.t === 'price_entries').map((r) => r.row);
    return { active, pharmacies: allowedPharmacies(prices, active) };
  }

  private batch(scanned: Stored[], limit: number, after: number, keep: (s: Stored) => boolean) {
    const page = scanned.sort((a, b) => a.seq - b.seq).slice(0, limit);
    return {
      rows: page.filter(keep).map(({ t, row }) => ({ t, r: row })),
      lastSeq: page.length ? page[page.length - 1]!.seq : after,
      more: scanned.length > limit,
    } satisfies ChangeBatch;
  }

  changesSince(peerId: string, after: number, limit: number) {
    const { active, pharmacies } = this.filter(peerId);
    const scanned = [...this.rows.values()].filter((r) => r.seq > after);
    return this.batch(scanned, limit, after, (s) =>
      mayShare(s.t, s.row, active, pharmacies, peerId),
    );
  }

  backfillRows(
    peerId: string,
    profiles: ReadonlySet<string>,
    afterSeq: number,
    upTo: number,
    limit: number,
  ) {
    const prices = [...this.rows.values()].filter((r) => r.t === 'price_entries').map((r) => r.row);
    const pharmacies = allowedPharmacies(prices, profiles);
    const scanned = [...this.rows.values()].filter((r) => r.seq > afterSeq && r.seq <= upTo);
    return this.batch(scanned, limit, afterSeq, (s) =>
      mayShare(s.t, s.row, profiles, pharmacies, peerId),
    );
  }

  apply(peerId: string, incoming: WireRow[]) {
    const { active } = this.filter(peerId);
    let applied = 0;
    let ignored = 0;
    for (const { t, r } of incoming) {
      if (!mayShare(t, r, active, null)) {
        ignored++;
        continue;
      }
      const key = `${t}:${r.id}`;
      if (!shouldApply(this.rows.get(key)?.row, r)) continue;
      this.rows.set(key, { t, row: { ...r }, seq: ++this.seq });
      applied++;
    }
    const max = maxUpdatedAt(incoming);
    if (max) this.clock = receive(this.clock, parseHlc(max), this.now());
    return { applied, ignored };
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

  shares(peerId: string) {
    return this.shareRows.filter((r) => r.peerId === peerId);
  }

  saveShares(change: ShareChange) {
    this.shareRows = applyChange(this.shareRows, change);
  }

  missingPhotos(peerId: string) {
    const { active } = this.filter(peerId);
    return [...this.rows.values()]
      .filter(
        (r) => r.t === 'photos' && r.row.deletedAt == null && active.has(r.row.profileId as string),
      )
      .filter((r) => {
        const data = this.files.get(r.row.id);
        return data == null || this.hash(data) !== r.row.sha256;
      })
      .map((r) => r.row.id);
  }

  async readPhoto(peerId: string, id: string) {
    const row = this.get('photos', id);
    if (!row || !this.filter(peerId).active.has(row.profileId as string)) return null;
    return this.files.get(id) ?? null;
  }

  async writePhoto(id: string, base64: string) {
    const row = this.get('photos', id);
    if (!row || this.hash(base64) !== row.sha256) return false;
    this.files.set(id, base64);
    return true;
  }

  relayState(peerId: string): RelayPeerState | null {
    const saved = this.relay.get(peerId);
    return saved ? (JSON.parse(saved) as RelayPeerState) : null;
  }

  saveRelayState(peerId: string, state: RelayPeerState) {
    this.relay.set(peerId, JSON.stringify(state));
  }

  /** Like a restore: cursors cleared, so everything is pulled again. */
  clearCursors() {
    this.received.clear();
    this.sentTo.clear();
    for (const [peerId, saved] of this.relay) {
      this.relay.set(peerId, JSON.stringify(afterRestore(JSON.parse(saved) as RelayPeerState)));
    }
  }

  fileSource(peerId: string, id: string) {
    const row = this.get('photos', id);
    const data = this.files.get(id);
    if (!row || data == null || !this.filter(peerId).active.has(row.profileId as string)) {
      return null;
    }
    return { ref: id, size: data.length };
  }

  async saveFileChunk(id: string, index: number, total: number, body: string) {
    const parts = this.chunks.get(id) ?? [];
    parts[index] = body;
    this.chunks.set(id, parts);
    for (let i = 0; i < total; i++) if (parts[i] == null) return 'partial' as const;
    this.chunks.delete(id);
    return (await this.writePhoto(id, parts.slice(0, total).join('')))
      ? ('done' as const)
      : ('bad' as const);
  }
}

import type { SyncedTableName } from '@/db/schema';

import type { RowVersion } from './hlc';
import type { ControlItem, ShareChange, ShareRow } from './sharing';

/** Bump when a synced table's columns change; phones on different versions won't sync. */
export const SYNC_SCHEMA_VERSION = 3;

export type WireRow = {
  t: SyncedTableName;
  r: RowVersion & { id: string; [column: string]: unknown };
};

/** A batch of rows; `lastSeq` is the highest local_seq looked at (sent or filtered out). */
export type ChangeBatch = { rows: WireRow[]; lastSeq: number; more: boolean };

/** Where sync reads and writes. SQLite in the app, in-memory in tests. */
export interface SyncStore {
  readonly deviceId: string;
  /** Rows with local_seq > after that this peer may have (shared profiles only), oldest first. */
  changesSince(peerId: string, after: number, limit: number): ChangeBatch;
  /**
   * Full history of newly shared profiles: their rows with afterSeq < local_seq <= upTo
   * (everything above upTo goes out with the normal changes anyway).
   */
  backfillRows(
    peerId: string,
    profiles: ReadonlySet<string>,
    afterSeq: number,
    upTo: number,
    limit: number,
  ): ChangeBatch;
  /** Merges rows of profiles shared with this peer (last writer wins); the rest is ignored. */
  apply(peerId: string, rows: WireRow[]): { applied: number; ignored: number };
  receivedSeq(peerId: string): number;
  setReceivedSeq(peerId: string, seq: number): void;
  setSentSeq(peerId: string, seq: number): void;
  shares(peerId: string): ShareRow[];
  saveShares(change: ShareChange): void;
  /** Photo ids of shared profiles whose file this phone lacks or whose hash doesn't match. */
  missingPhotos(peerId: string): string[];
  /** Base64 of a file of a profile shared with this peer; null otherwise. */
  readPhoto(peerId: string, id: string): Promise<string | null>;
  /** Saves base64 data if its sha256 matches the photo row; false otherwise. */
  writePhoto(id: string, base64: string): Promise<boolean>;
}

export type Message =
  | { type: 'hello'; deviceId: string; schema: number; after: number; relay?: string }
  | { type: 'control'; items: ControlItem[] }
  | { type: 'changes'; rows: WireRow[]; lastSeq: number; done: boolean }
  | { type: 'ack'; seq: number }
  | { type: 'photosNeed'; ids: string[] }
  | { type: 'photo'; id: string; index: number; total: number; data: string }
  | { type: 'photosDone' }
  | { type: 'bye' }
  | { type: 'error'; reason: string };

/** An authenticated, ordered message pipe to one peer. */
export interface Channel {
  send(message: Message): void;
  onMessage(listener: (message: Message) => void): () => void;
  onClose(listener: () => void): () => void;
  close(): void;
}

/** A raw line-framed connection (one JSON message per line). */
export interface LineConnection {
  send(line: string): void;
  onLine(listener: (line: string) => void): () => void;
  onClose(listener: () => void): () => void;
  close(): void;
}

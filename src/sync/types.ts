import type { SyncedTableName } from '@/db/schema';

import type { RowVersion } from './hlc';

/** Bump when a synced table's columns change; phones on different versions won't sync. */
export const SYNC_SCHEMA_VERSION = 1;

export type WireRow = {
  t: SyncedTableName;
  r: RowVersion & { id: string; [column: string]: unknown };
};

/** Where sync reads and writes. SQLite in the app, in-memory in tests. */
export interface SyncStore {
  readonly deviceId: string;
  /** Changed rows with local_seq > after, oldest first. lastSeq is the highest included. */
  changesSince(after: number, limit: number): { rows: WireRow[]; lastSeq: number };
  /** Merges rows (last writer wins); returns how many were written. */
  apply(rows: WireRow[]): number;
  receivedSeq(peerId: string): number;
  setReceivedSeq(peerId: string, seq: number): void;
  setSentSeq(peerId: string, seq: number): void;
  /** Photo ids whose file this phone lacks or whose hash doesn't match. */
  missingPhotos(): string[];
  readPhoto(id: string): Promise<string | null>;
  /** Saves base64 data if its sha256 matches the photo row; false otherwise. */
  writePhoto(id: string, base64: string): Promise<boolean>;
}

export type Message =
  | { type: 'hello'; deviceId: string; schema: number; after: number }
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

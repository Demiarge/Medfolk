import type { BoxState, PacketInfo, Store } from './mailbox.ts';

export type SqlValue = string | number | Uint8Array | null;
export type SqlRow = Record<string, SqlValue>;

/** The bit of SQLite both servers provide (Durable Object `ctx.storage.sql`, node:sqlite). */
export interface Sql {
  run(query: string, ...params: SqlValue[]): void;
  all(query: string, ...params: SqlValue[]): SqlRow[];
  transaction<T>(fn: () => T): T;
}

// `data` last, so listing never reads the blob pages.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS boxes (
  box TEXT PRIMARY KEY,
  last_seq INTEGER NOT NULL,
  delivered INTEGER NOT NULL,
  touched INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS packets (
  box TEXT NOT NULL,
  seq INTEGER NOT NULL,
  at INTEGER NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (box, seq)
);
`;

function num(value: SqlValue | undefined): number {
  if (typeof value !== 'number') throw new Error('expected a number column');
  return value;
}

export class SqlStore implements Store {
  readonly sql: Sql;

  constructor(sql: Sql) {
    this.sql = sql;
  }

  transaction<T>(fn: () => T): T {
    return this.sql.transaction(fn);
  }

  box(box: string): BoxState | undefined {
    const row = this.sql.all(
      'SELECT last_seq, delivered, touched FROM boxes WHERE box = ?',
      box,
    )[0];
    if (!row) return undefined;
    return { lastSeq: num(row.last_seq), delivered: num(row.delivered), touched: num(row.touched) };
  }

  saveBox(box: string, state: BoxState): void {
    this.sql.run(
      `INSERT INTO boxes (box, last_seq, delivered, touched) VALUES (?, ?, ?, ?)
       ON CONFLICT (box) DO UPDATE SET
         last_seq = excluded.last_seq, delivered = excluded.delivered, touched = excluded.touched`,
      box,
      state.lastSeq,
      state.delivered,
      state.touched,
    );
  }

  dropBox(box: string): void {
    this.sql.run('DELETE FROM packets WHERE box = ?', box);
    this.sql.run('DELETE FROM boxes WHERE box = ?', box);
  }

  boxes(): string[] {
    return this.sql.all('SELECT box FROM boxes').map((row) => String(row.box));
  }

  addPacket(box: string, info: PacketInfo, data: Uint8Array): void {
    this.sql.run(
      'INSERT INTO packets (box, seq, at, size, data) VALUES (?, ?, ?, ?, ?)',
      box,
      info.seq,
      info.at,
      info.size,
      data,
    );
  }

  packets(box: string): PacketInfo[] {
    return this.sql
      .all('SELECT seq, at, size FROM packets WHERE box = ? ORDER BY seq', box)
      .map((row) => ({ seq: num(row.seq), at: num(row.at), size: num(row.size) }));
  }

  packet(box: string, seq: number): Uint8Array | undefined {
    const row = this.sql.all('SELECT data FROM packets WHERE box = ? AND seq = ?', box, seq)[0];
    const data = row?.data;
    return data instanceof Uint8Array ? data : undefined;
  }

  deletePacketsUpTo(box: string, seq: number): void {
    this.sql.run('DELETE FROM packets WHERE box = ? AND seq <= ?', box, seq);
  }

  deletePacketsAt(box: string, atOrBefore: number): void {
    this.sql.run('DELETE FROM packets WHERE box = ? AND at <= ?', box, atOrBefore);
  }
}

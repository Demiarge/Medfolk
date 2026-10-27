/**
 * @jest-environment node
 */
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getTableConfig, type SQLiteTable } from 'drizzle-orm/sqlite-core';

import * as schema from './schema';

type Journal = { entries: { idx: number; tag: string }[] };
type SqliteModule = typeof import('node:sqlite');

const MIGRATIONS_DIR = join(__dirname, 'migrations');
const SYNC_COLUMNS = ['id', 'created_at', 'updated_at', 'deleted_at', 'updated_by', 'local_seq'];
const LOCAL_ONLY = ['app_settings', 'profile_device_prefs', 'peers', 'sync_state'];

function loadSqlite(): SqliteModule | undefined {
  try {
    // node:sqlite needs Node 22.5+
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('node:sqlite') as SqliteModule;
  } catch {
    return undefined;
  }
}

function migratedDatabase(sqlite: SqliteModule) {
  const db = new sqlite.DatabaseSync(':memory:');
  const journal = JSON.parse(
    readFileSync(join(MIGRATIONS_DIR, 'meta', '_journal.json'), 'utf8'),
  ) as Journal;
  for (const entry of [...journal.entries].sort((a, b) => a.idx - b.idx)) {
    const sql = readFileSync(join(MIGRATIONS_DIR, `${entry.tag}.sql`), 'utf8');
    for (const statement of sql.split('--> statement-breakpoint')) {
      if (statement.trim()) db.exec(statement);
    }
  }
  return db;
}

const allTables: SQLiteTable[] = (Object.values(schema) as unknown[]).filter(
  (value): value is SQLiteTable =>
    typeof value === 'object' && value !== null && Symbol.for('drizzle:IsDrizzleTable') in value,
);

const sqlite = loadSqlite();

describe('schema rules', () => {
  it('every synced table has the sync columns and a local_seq index', () => {
    for (const table of Object.values(schema.SYNCED_TABLES)) {
      const config = getTableConfig(table);
      const names = config.columns.map((c) => c.name);
      expect({
        table: config.name,
        missing: SYNC_COLUMNS.filter((c) => !names.includes(c)),
      }).toEqual({ table: config.name, missing: [] });
      const id = config.columns.find((c) => c.name === 'id');
      expect(id?.primary).toBe(true);
      expect(config.columns.find((c) => c.name === 'deleted_at')?.notNull).toBe(false);
      const indexed = config.indexes.some((i) =>
        i.config.columns.some((c) => 'name' in c && c.name === 'local_seq'),
      );
      expect({ table: config.name, indexed }).toEqual({ table: config.name, indexed: true });
    }
  });

  it('local-only tables are never in the synced set', () => {
    const synced = Object.values(schema.SYNCED_TABLES).map((t) => getTableConfig(t).name);
    for (const name of LOCAL_ONLY) expect(synced).not.toContain(name);
    const all = allTables.map((t) => getTableConfig(t).name).sort();
    expect([...synced, ...LOCAL_ONLY].sort()).toEqual(all);
  });

  it('money columns are integers (minor units), never REAL', () => {
    for (const table of allTables) {
      for (const column of getTableConfig(table).columns) {
        if (/_minor$/.test(column.name)) expect(column.getSQLType()).toBe('integer');
      }
    }
  });
});

(sqlite ? describe : describe.skip)('migrations', () => {
  it('create exactly the tables and columns in schema.ts', () => {
    const db = migratedDatabase(sqlite!);
    for (const table of allTables) {
      const config = getTableConfig(table);
      const rows = db.prepare(`PRAGMA table_info(${config.name})`).all() as {
        name: string;
        type: string;
        notnull: number;
        pk: number;
      }[];
      const actual = rows.map((r) => [r.name, r.type.toLowerCase(), r.notnull === 1 || r.pk === 1]);
      const expected = config.columns.map((c) => [c.name, c.getSQLType(), c.notNull || c.primary]);
      expect({ table: config.name, columns: actual.sort() }).toEqual({
        table: config.name,
        columns: expected.sort(),
      });
    }
    const tableNames = (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all() as { name: string }[]
    ).map((r) => r.name);
    expect(tableNames).toEqual(allTables.map((t) => getTableConfig(t).name).sort());
    db.close();
  });

  it('accept a row with sync columns and keep tombstoned rows', () => {
    const db = migratedDatabase(sqlite!);
    db.prepare(
      `INSERT INTO profiles (id, created_at, updated_at, deleted_at, updated_by, local_seq, name, color, sort_order)
       VALUES ('p1', 1, '001763712000000-00000', NULL, 'dev-a', 1, 'Abbu', 'sky', 0)`,
    ).run();
    db.prepare(
      `UPDATE profiles SET deleted_at = 2, updated_at = '001763712000001-00000', local_seq = 2 WHERE id = 'p1'`,
    ).run();
    const row = db.prepare('SELECT name, deleted_at FROM profiles WHERE id = ?').get('p1');
    expect(row).toEqual({ name: 'Abbu', deleted_at: 2 });
    db.close();
  });
});

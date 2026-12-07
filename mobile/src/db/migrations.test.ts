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
const LOCAL_ONLY = [
  'app_settings',
  'profile_device_prefs',
  'peers',
  'sync_state',
  'profile_shares',
  'relay_peers',
];

function loadSqlite(): SqliteModule | undefined {
  try {
    // node:sqlite needs Node 22.5+
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('node:sqlite') as SqliteModule;
  } catch {
    return undefined;
  }
}

function journalEntries() {
  const journal = JSON.parse(
    readFileSync(join(MIGRATIONS_DIR, 'meta', '_journal.json'), 'utf8'),
  ) as Journal;
  return [...journal.entries].sort((a, b) => a.idx - b.idx);
}

function runMigration(db: InstanceType<SqliteModule['DatabaseSync']>, tag: string) {
  const sql = readFileSync(join(MIGRATIONS_DIR, `${tag}.sql`), 'utf8');
  for (const statement of sql.split('--> statement-breakpoint')) {
    if (statement.trim()) db.exec(statement);
  }
}

/** Runs migrations up to (and including) `upTo`, or all of them. */
function migratedDatabase(sqlite: SqliteModule, upTo?: number) {
  const db = new sqlite.DatabaseSync(':memory:');
  for (const entry of journalEntries()) {
    if (upTo != null && entry.idx > upTo) break;
    runMigration(db, entry.tag);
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
       VALUES ('p1', 1, '001763712000000-00000', NULL, 'dev-a', 1, 'Father', 'sky', 0)`,
    ).run();
    db.prepare(
      `UPDATE profiles SET deleted_at = 2, updated_at = '001763712000001-00000', local_seq = 2 WHERE id = 'p1'`,
    ).run();
    const row = db.prepare('SELECT name, deleted_at FROM profiles WHERE id = ?').get('p1');
    expect(row).toEqual({ name: 'Father', deleted_at: 2 });
    db.close();
  });

  it('0001 keeps old data: slot profiles, visit dates, doctor phones, existing pairs shared', () => {
    const db = migratedDatabase(sqlite!, 0);
    const sync = (id: string, seq: number) =>
      `'${id}', 1000, '001763712000000-0000${seq}', NULL, 'dev-a', ${seq}`;
    db.exec(`
      INSERT INTO profiles VALUES (${sync('p1', 1)}, 'Father', 'sky', 0);
      INSERT INTO profiles (id, created_at, updated_at, deleted_at, updated_by, local_seq, name, color, sort_order)
        VALUES ('p2', 1000, '001763712000000-00002', 5, 'dev-a', 2, 'Gone', 'pink', 1);
      INSERT INTO medicines (id, created_at, updated_at, deleted_at, updated_by, local_seq, profile_id, name, type,
        dose_unit, course_start_date) VALUES (${sync('m1', 3)}, 'p1', 'Napa', 'tablet', 'piece', '2026-11-01');
      INSERT INTO medicine_slots (id, created_at, updated_at, deleted_at, updated_by, local_seq, medicine_id, slot, amount)
        VALUES (${sync('m1:morning', 4)}, 'm1', 'morning', 1);
      INSERT INTO doctors (id, created_at, updated_at, deleted_at, updated_by, local_seq, profile_id, name, phone)
        VALUES (${sync('d1', 5)}, 'p1', 'Dr Rahman', ' 01711 000000 ');
      INSERT INTO doctors (id, created_at, updated_at, deleted_at, updated_by, local_seq, profile_id, name, phone)
        VALUES (${sync('d2', 6)}, 'p1', 'Dr Noor', NULL);
      INSERT INTO appointments (id, created_at, updated_at, deleted_at, updated_by, local_seq, profile_id, starts_at)
        VALUES (${sync('a1', 7)}, 'p1', 1795406400000);
      INSERT INTO peers (device_id, name, paired_at) VALUES ('peer-b', 'Mother phone', 42);
    `);
    runMigration(db, journalEntries()[1]!.tag);

    expect(db.prepare('SELECT profile_id FROM medicine_slots').get()).toEqual({ profile_id: 'p1' });
    expect(db.prepare('SELECT * FROM contacts').all()).toEqual([
      {
        id: 'doctor-phone:d1',
        created_at: 1000,
        updated_at: '001763712000000-00005',
        deleted_at: null,
        updated_by: 'dev-a',
        local_seq: 5,
        profile_id: 'p1',
        owner_type: 'doctor',
        owner_id: 'd1',
        kind: 'phone',
        label: null,
        value: '01711 000000',
        sort_order: 0,
      },
    ]);
    const visit = db.prepare('SELECT visit_date, visit_minute, kind FROM appointments').get() as {
      visit_date: string;
      visit_minute: number;
      kind: string;
    };
    expect(visit.kind).toBe('visit');
    expect(visit.visit_date).toMatch(/^2026-11-2[23]$/);
    expect(visit.visit_minute).toBeGreaterThanOrEqual(0);
    expect(db.prepare('SELECT * FROM profile_shares').all()).toEqual([
      {
        profile_id: 'p1',
        peer_id: 'peer-b',
        state: 'active',
        direction: 'out',
        profile_name: 'Father',
        notify: null,
        shared_at: 42,
        backfill_done: 1,
      },
    ]);
    db.close();
  });
});

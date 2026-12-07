/**
 * @jest-environment node
 */
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { DatabaseSync } from 'node:sqlite';

import { todayLocal } from '@/domain/dates';

import { answerRemoval, readHolders, refreshHolders, requestRemoval } from './holders';

// jest.mock calls are hoisted above the imports.
// Drizzle's expo driver on top of node:sqlite, so the real queries run.
jest.mock('expo-sqlite', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DatabaseSync: Database } = require('node:sqlite') as typeof import('node:sqlite');
  const mockDb = new Database(':memory:');
  const bind = (params: unknown[] = []) =>
    params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p) as string);
  const reads = (sql: string) =>
    /^\s*(select|with|pragma)/i.test(sql) || /\breturning\b/i.test(sql);
  return {
    mockDb,
    openDatabaseSync: () => ({
      execSync: (sql: string) => mockDb.exec(sql),
      prepareSync: (sql: string) => {
        const statement = mockDb.prepare(sql);
        return {
          executeSync: (params: unknown[]) => {
            if (reads(sql)) {
              const rows = statement.all(...bind(params));
              return { getAllSync: () => rows, getFirstSync: () => rows[0] ?? null };
            }
            const result = statement.run(...bind(params));
            return { changes: Number(result.changes), lastInsertRowId: 0 };
          },
          executeForRawResultSync: (params: unknown[]) => {
            statement.setReturnArrays(true);
            const rows = statement.all(...bind(params));
            return { getAllSync: () => rows, getFirstSync: () => rows[0] ?? null };
          },
          finalizeSync: () => undefined,
        };
      },
    }),
    addDatabaseChangeListener: () => ({ remove: () => undefined }),
  };
});
jest.mock('expo-device', () => ({}));
jest.mock('expo-crypto', () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  randomUUID: () => (require('node:crypto') as typeof import('node:crypto')).randomUUID(),
}));

const sqlite: DatabaseSync = jest.requireMock<{ mockDb: DatabaseSync }>('expo-sqlite').mockDb;

const DIR = join(__dirname, '..', 'migrations');
const journal = JSON.parse(readFileSync(join(DIR, 'meta', '_journal.json'), 'utf8')) as {
  entries: { tag: string }[];
};
for (const { tag } of journal.entries) {
  for (const part of readFileSync(join(DIR, `${tag}.sql`), 'utf8').split(
    '--> statement-breakpoint',
  )) {
    if (part.trim()) sqlite.exec(part);
  }
}

const now = Date.now();
const today = todayLocal(now);
const run = (sql: string, ...params: (string | number | null)[]) =>
  sqlite.prepare(sql).run(...params);
const all = (sql: string, ...params: string[]) => sqlite.prepare(sql).all(...params);
const sync = (id: string, seq: number) => [id, 1, `00${now}-00000`, null, 'X', seq] as const;

run(`INSERT INTO app_settings VALUES ('device.id', '"A"'), ('device.name', '"Pixel"')`);
run(`INSERT INTO profiles VALUES (?, ?, ?, ?, ?, ?, 'Father', 'sky', 0, NULL)`, ...sync('p1', 1));
run(`INSERT INTO profiles VALUES (?, ?, ?, ?, ?, ?, 'Mother', 'sky', 1, NULL)`, ...sync('p2', 2));
run(
  `INSERT INTO peers (device_id, name, paired_at, last_sync_at) VALUES ('B', 'Mum phone', 1, ?)`,
  now,
);
const shareB = (notify: string | null) =>
  run(
    `INSERT OR REPLACE INTO profile_shares VALUES ('p1', 'B', 'active', 'out', 'Father', ?, 1, 1)`,
    notify,
  );
shareB(null);
const holderRow = (deviceId: string, links: string[], seq: number) =>
  run(
    `INSERT INTO profile_holders VALUES (?, ?, ?, ?, ?, ?, 'p1', ?, ?, ?, ?)`,
    ...sync(`p1:${deviceId}`, seq),
    deviceId,
    `${deviceId} phone`,
    JSON.stringify(links),
    today,
  );
const request = (id: string, targetId: string, askedId: string, seq: number) =>
  run(
    `INSERT INTO removal_requests VALUES (?, ?, ?, ?, ?, ?, 'p1', ?, ?, 'X', 'X phone', NULL, NULL)`,
    ...sync(id, seq),
    targetId,
    askedId,
  );
const own = () =>
  all(`SELECT profile_id, links, synced_on, local_seq FROM profile_holders WHERE device_id = 'A'`);

describe('who has my profiles, on SQLite', () => {
  it('writes this phone’s row for shared profiles only, and only when it changes', () => {
    refreshHolders();
    const first = own();
    expect(first).toEqual([
      { profile_id: 'p1', links: '["B"]', synced_on: today, local_seq: expect.any(Number) },
    ]);
    refreshHolders();
    expect(own()).toEqual(first);
  });

  it('finds phones through others, and asks the right phone once', () => {
    holderRow('B', ['A', 'C'], 10);
    holderRow('C', ['B'], 11);
    const p1 = readHolders().byProfile.get('p1')!;
    expect(p1.map((h) => [h.deviceId, h.name, h.direct, h.through, h.askable])).toEqual([
      ['B', 'Mum phone', true, [], []],
      ['C', 'C phone', false, ['B'], ['B']],
    ]);
    expect(readHolders().byProfile.get('p2')).toEqual([]);

    requestRemoval('p1', p1[1]!);
    requestRemoval('p1', p1[1]!);
    expect(all(`SELECT target_id, asked_id, by_id, by_name, answer FROM removal_requests`)).toEqual(
      [{ target_id: 'C', asked_id: 'B', by_id: 'A', by_name: 'Pixel', answer: null }],
    );
  });

  it('answers requests asked of this phone, and settles ones about phones it doesn’t share with', () => {
    request('r1', 'B', 'A', 20);
    request('r2', 'B', 'A', 21);
    request('r3', 'Z', 'A', 22);
    refreshHolders();
    const answers = () =>
      all(`SELECT id, answer FROM removal_requests WHERE asked_id = 'A' ORDER BY id`);
    expect(answers()).toEqual([
      { id: 'r1', answer: null },
      { id: 'r2', answer: null },
      { id: 'r3', answer: 'removed' },
    ]);
    const { requests } = readHolders();
    answerRemoval(
      requests.find((r) => r.id === 'r1')!,
      'kept',
    );
    expect(answers()).toEqual([
      { id: 'r1', answer: 'kept' },
      { id: 'r2', answer: 'kept' },
      { id: 'r3', answer: 'removed' },
    ]);
  });

  it('drops a phone from its row once the share is being stopped', () => {
    shareB('unshare');
    refreshHolders();
    expect(own()).toEqual([
      { profile_id: 'p1', links: '[]', synced_on: today, local_seq: expect.any(Number) },
    ]);
    expect(readHolders().byProfile.get('p1')).toEqual([]);
  });
});

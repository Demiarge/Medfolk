import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_EXPIRY_DAYS, Relay, relayConfig, type Store } from '../src/mailbox.ts';
import { nodeSql, openDatabase } from '../src/node.ts';
import { SqlStore, type Sql } from '../src/sql-store.ts';
import { MemoryStore } from './memory-store.ts';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1);
const A = 'A'.repeat(43);
const B = 'B'.repeat(43);

const bytes = (...values: number[]): Uint8Array => Uint8Array.from(values);

const stores: Record<string, () => Store> = {
  memory: () => new MemoryStore(),
  sqlite: () => new SqlStore(nodeSql(openDatabase(':memory:'))),
};

function setup(makeStore: () => Store, expiryDays = 10) {
  const clock = { now: T0 };
  const store = makeStore();
  const relay = new Relay(store, {
    ...relayConfig(String(expiryDays)),
    now: () => clock.now,
  });
  return { relay, store, clock };
}

for (const [name, makeStore] of Object.entries(stores)) {
  describe(`relay rules (${name} store)`, () => {
    it('hands out increasing seqs and lists packets oldest first', () => {
      const { relay, clock } = setup(makeStore);
      const first = relay.put(A, bytes(1, 2, 3));
      const second = relay.put(A, bytes(4)); // same millisecond
      clock.now += 5;
      const third = relay.put(A, bytes(5, 6));
      assert.ok(second > first && third > second);
      assert.deepEqual(relay.list(A), {
        delivered: 0,
        packets: [
          { seq: first, at: T0, size: 3 },
          { seq: second, at: T0, size: 1 },
          { seq: third, at: T0 + 5, size: 2 },
        ],
      });
    });

    it('returns the exact bytes, every byte value', () => {
      const { relay } = setup(makeStore);
      const data = Uint8Array.from({ length: 256 * 4 }, (_, i) => i % 256);
      const seq = relay.put(A, data);
      assert.deepEqual(relay.get(A, seq), data);
      assert.equal(relay.get(A, seq + 1), undefined);
    });

    it('keeps mailboxes apart', () => {
      const { relay } = setup(makeStore);
      const seq = relay.put(A, bytes(1));
      assert.deepEqual(relay.list(B), { delivered: 0, packets: [] });
      assert.equal(relay.get(B, seq), undefined);
      assert.equal(relay.ack(B, seq), 0);
      assert.equal(relay.list(A).packets.length, 1);
    });

    it('ack deletes up to the number and remembers it', () => {
      const { relay, clock } = setup(makeStore);
      const s1 = relay.put(A, bytes(1));
      clock.now += 1;
      const s2 = relay.put(A, bytes(2));
      clock.now += 1;
      const s3 = relay.put(A, bytes(3));
      assert.equal(relay.ack(A, s2), s2);
      assert.deepEqual(
        relay.list(A).packets.map((p) => p.seq),
        [s3],
      );
      assert.equal(relay.list(A).delivered, s2);
      assert.equal(relay.get(A, s1), undefined);
      // An older ack changes nothing; one past the last seq stops at the last seq.
      assert.equal(relay.ack(A, s1), s2);
      assert.equal(relay.ack(A, s3 + 1000), s3);
      assert.deepEqual(relay.list(A), { delivered: s3, packets: [] });
    });

    it('a packet uploaded while the receiver works survives its ack', () => {
      const { relay, clock } = setup(makeStore);
      relay.put(A, bytes(1));
      const seen = relay.list(A).packets.map((p) => p.seq);
      clock.now += 1;
      const late = relay.put(A, bytes(2));
      relay.ack(A, Math.max(...seen));
      assert.deepEqual(
        relay.list(A).packets.map((p) => p.seq),
        [late],
      );
    });

    it('expires undelivered packets so the sender can tell them from delivered ones', () => {
      const { relay, clock } = setup(makeStore);
      const s1 = relay.put(A, bytes(1));
      clock.now += 1;
      const s2 = relay.put(A, bytes(2));
      relay.ack(A, s1);
      clock.now += 10 * DAY;
      // s2 is past its expiry: gone, and above `delivered`, so the sender sends it again.
      const list = relay.list(A);
      assert.deepEqual(list.packets, []);
      assert.equal(list.delivered, s1);
      assert.ok(s2 > list.delivered);
      assert.equal(relay.get(A, s2), undefined);
    });

    it('keeps a packet until the expiry is fully over', () => {
      const { relay, clock } = setup(makeStore);
      const seq = relay.put(A, bytes(1));
      clock.now += 10 * DAY - 1;
      assert.deepEqual(relay.get(A, seq), bytes(1));
      clock.now += 1;
      assert.equal(relay.get(A, seq), undefined);
    });

    it('drops a mailbox empty and idle for 3 expiry periods; seqs never repeat afterwards', () => {
      const { relay, store, clock } = setup(makeStore);
      const old = relay.put(A, bytes(1));
      relay.ack(A, old);
      clock.now += 30 * DAY - 1;
      relay.sweep();
      assert.deepEqual(store.boxes(), [A]);
      assert.equal(relay.list(A).delivered, old);
      clock.now += 1;
      relay.sweep();
      assert.deepEqual(store.boxes(), []);
      const fresh = relay.put(A, bytes(2));
      assert.ok(fresh > old);
      assert.equal(relay.list(A).delivered, 0);
    });

    it('sweeps every mailbox and says when the next sweep is due', () => {
      const { relay, store, clock } = setup(makeStore);
      assert.equal(relay.nextSweep(), undefined);
      relay.put(A, bytes(1));
      clock.now += DAY;
      relay.put(B, bytes(2));
      assert.equal(relay.nextSweep(), T0 + 10 * DAY);
      clock.now = T0 + 10 * DAY;
      relay.sweep();
      assert.deepEqual(relay.store.packets(A), []);
      assert.equal(relay.store.packets(B).length, 1);
      assert.equal(relay.nextSweep(), T0 + 11 * DAY);
      clock.now = T0 + 11 * DAY;
      relay.sweep();
      assert.deepEqual(relay.store.packets(B), []);
      // Both empty now; their numbers stay until 3 periods after the last upload.
      assert.equal(relay.nextSweep(), T0 + 30 * DAY);
      clock.now = T0 + 30 * DAY;
      relay.sweep();
      assert.deepEqual(store.boxes(), [B]);
      clock.now = T0 + 31 * DAY;
      relay.sweep();
      assert.deepEqual(store.boxes(), []);
      assert.equal(relay.nextSweep(), undefined);
    });

    it('decimal expiry days work (for testing)', () => {
      const { relay, clock } = setup(makeStore, 0.0001);
      const seq = relay.put(A, bytes(1));
      clock.now += 0.0001 * DAY;
      assert.equal(relay.get(A, seq), undefined);
    });
  });
}

describe('sqlite transactions', () => {
  it('a failed upload leaves nothing behind', () => {
    const real = nodeSql(openDatabase(':memory:'));
    let failBoxWrite = true;
    const sql: Sql = {
      ...real,
      run(query, ...params) {
        if (failBoxWrite && query.includes('INSERT INTO boxes')) throw new Error('boom');
        real.run(query, ...params);
      },
    };
    const relay = new Relay(new SqlStore(sql), relayConfig(undefined));
    assert.throws(() => relay.put(A, bytes(1)), /boom/);
    assert.deepEqual(relay.list(A), { delivered: 0, packets: [] });
    failBoxWrite = false;
    relay.put(A, bytes(2));
    assert.equal(relay.list(A).packets.length, 1);
  });
});

describe('relayConfig', () => {
  it('reads EXPIRY_DAYS, falling back to the default', () => {
    assert.equal(relayConfig(undefined).expiryDays, DEFAULT_EXPIRY_DAYS);
    assert.equal(DEFAULT_EXPIRY_DAYS, 10);
    assert.equal(relayConfig('3').expiryDays, 3);
    assert.equal(relayConfig(' 0.5 ').expiryDays, 0.5);
    for (const bad of ['', 'abc', '0', '-2', 'Infinity']) {
      assert.equal(relayConfig(bad).expiryDays, 10, bad);
    }
  });
});

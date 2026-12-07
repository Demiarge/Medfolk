import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, describe, it } from 'node:test';

import {
  handle,
  MAILBOX_HEADER,
  MAX_PACKET_BYTES,
  Relay,
  relayConfig,
  type Store,
} from '../src/mailbox.ts';
import { startServer, type RunningServer } from '../src/node.ts';
import { MemoryStore } from './memory-store.ts';

const BOX = randomBytes(32).toString('base64url');
const config = relayConfig('10');

function request(path: string, init: RequestInit & { box?: string | null } = {}): Request {
  const headers = new Headers(init.headers);
  const box = init.box === undefined ? BOX : init.box;
  if (box !== null) headers.set(MAILBOX_HEADER, box);
  return new Request(`http://relay.test${path}`, { ...init, headers });
}

describe('HTTP API (handler)', () => {
  const relay = new Relay(new MemoryStore(), config);
  const call = (req: Request) => handle(req, relay, config);

  it('answers info and the root page', async () => {
    const res = await call(request('/v1/info', { box: null }));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      service: 'medfolk-relay',
      api: 1,
      expiryDays: 10,
      maxPacketBytes: MAX_PACKET_BYTES,
    });
    const root = await call(request('/', { box: null }));
    assert.equal(await root.text(), 'Medfolk relay\n');
  });

  it('upload, list, download, delete', async () => {
    const up = await call(request('/v1/packets', { method: 'POST', body: Uint8Array.of(9, 8, 7) }));
    assert.equal(up.status, 201);
    const { seq } = (await up.json()) as { seq: number };

    const list = (await (await call(request('/v1/packets'))).json()) as {
      delivered: number;
      packets: { seq: number; size: number }[];
    };
    assert.equal(list.delivered, 0);
    assert.deepEqual(
      list.packets.map((p) => [p.seq, p.size]),
      [[seq, 3]],
    );

    const down = await call(request(`/v1/packets/${seq}`));
    assert.equal(down.headers.get('content-type'), 'application/octet-stream');
    assert.deepEqual(new Uint8Array(await down.arrayBuffer()), Uint8Array.of(9, 8, 7));

    const del = await call(request(`/v1/packets?upTo=${seq}`, { method: 'DELETE' }));
    assert.deepEqual(await del.json(), { delivered: seq });
    assert.equal((await call(request(`/v1/packets/${seq}`))).status, 404);
  });

  it('wants a valid mailbox id in the header', async () => {
    assert.equal((await call(request('/v1/packets', { box: null }))).status, 400);
    assert.equal((await call(request('/v1/packets', { box: 'short' }))).status, 400);
    assert.equal((await call(request('/v1/packets', { box: 'x'.repeat(40) + '/' }))).status, 400);
  });

  it('rejects bad requests', async () => {
    assert.equal((await call(request('/v1/packets/abc'))).status, 400);
    assert.equal((await call(request('/v1/packets?upTo=-1', { method: 'DELETE' }))).status, 400);
    assert.equal((await call(request('/v1/packets', { method: 'POST' }))).status, 400);
    assert.equal((await call(request('/v1/packets', { method: 'PUT', body: 'x' }))).status, 405);
    assert.equal((await call(request('/v1/packets/1', { method: 'DELETE' }))).status, 405);
    assert.equal((await call(request('/v1/nothing'))).status, 404);
  });

  it('refuses a packet over the limit, with or without a length', async () => {
    const big = new Uint8Array(config.maxPacketBytes + 1);
    const declared = await call(request('/v1/packets', { method: 'POST', body: big }));
    assert.equal(declared.status, 413);
    const streamed = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(big.subarray(0, 4_000_000));
        controller.enqueue(big.subarray(4_000_000));
        controller.close();
      },
    });
    const chunked = await call(
      request('/v1/packets', {
        method: 'POST',
        body: streamed,
        duplex: 'half',
      } as RequestInit),
    );
    assert.equal(chunked.status, 413);
    const exact = await call(request('/v1/packets', { method: 'POST', body: big.subarray(1) }));
    assert.equal(exact.status, 201);
  });

  it('says 507 when storage is full, and never logs the mailbox id', async () => {
    const full: Store = new MemoryStore();
    full.addPacket = () => {
      throw new Error('database or disk is full: SQLITE_FULL');
    };
    const res = await handle(
      request('/v1/packets', { method: 'POST', body: 'x' }),
      new Relay(full, config),
      config,
    );
    assert.equal(res.status, 507);
    assert.deepEqual(await res.json(), { error: 'storage_full' });

    const broken: Store = new MemoryStore();
    broken.packets = () => {
      throw new Error('disk on fire');
    };
    const logged: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => logged.push(...args);
    try {
      const res500 = await handle(request('/v1/packets'), new Relay(broken, config), config);
      assert.equal(res500.status, 500);
    } finally {
      console.error = original;
    }
    assert.ok(logged.length > 0);
    assert.ok(!logged.join(' ').includes(BOX));
  });
});

describe('Node server', () => {
  let server: RunningServer;
  const clock = { now: Date.UTC(2026, 11, 1) };

  before(async () => {
    server = await startServer({
      port: 0,
      host: '127.0.0.1',
      dbPath: ':memory:',
      config: { ...config, now: () => clock.now },
    });
  });
  after(() => server.close());

  const http = (path: string, init: RequestInit = {}, box = BOX) =>
    fetch(`${server.url}${path}`, {
      ...init,
      headers: { [MAILBOX_HEADER]: box, ...(init.headers as Record<string, string>) },
    });

  it('round-trips a 1 MB binary packet over real HTTP', async () => {
    const data = new Uint8Array(randomBytes(1_000_000));
    const up = await http('/v1/packets', { method: 'POST', body: data });
    assert.equal(up.status, 201);
    const { seq } = (await up.json()) as { seq: number };
    const down = await http(`/v1/packets/${seq}`);
    assert.equal(down.status, 200);
    assert.deepEqual(new Uint8Array(await down.arrayBuffer()), data);
    const del = await http(`/v1/packets?upTo=${seq}`, { method: 'DELETE' });
    assert.deepEqual(await del.json(), { delivered: seq });
  });

  it('expires packets after EXPIRY_DAYS', async () => {
    const box = randomBytes(32).toString('base64url');
    const up = await http('/v1/packets', { method: 'POST', body: 'hello' }, box);
    const { seq } = (await up.json()) as { seq: number };
    clock.now += 10 * 86_400_000;
    assert.equal((await http(`/v1/packets/${seq}`, {}, box)).status, 404);
    assert.deepEqual(await (await http('/v1/packets', {}, box)).json(), {
      delivered: 0,
      packets: [],
    });
  });

  it('answers info without a mailbox', async () => {
    const res = await fetch(`${server.url}/v1/info`);
    assert.equal(((await res.json()) as { expiryDays: number }).expiryDays, 10);
  });

  const upload = async (box: string, body: Uint8Array): Promise<number> => {
    const res = await http('/v1/packets', { method: 'POST', body }, box);
    assert.equal(res.status, 201);
    return ((await res.json()) as { seq: number }).seq;
  };
  const listed = async (box: string) =>
    (await (await http('/v1/packets', {}, box)).json()) as {
      delivered: number;
      packets: { seq: number }[];
    };
  const download = async (box: string, seq: number) =>
    new Uint8Array(await (await http(`/v1/packets/${seq}`, {}, box)).arrayBuffer());

  it('parallel uploads to one mailbox each get their own seq, none lost', async () => {
    const box = randomBytes(32).toString('base64url');
    const bodies = Array.from({ length: 25 }, (_, i) => new Uint8Array(randomBytes(1000 + i)));
    const seqs = await Promise.all(bodies.map((body) => upload(box, body)));
    assert.equal(new Set(seqs).size, bodies.length);
    assert.deepEqual(
      (await listed(box)).packets.map((p) => p.seq),
      [...seqs].sort((a, b) => a - b),
    );
    for (const [i, seq] of seqs.entries()) assert.deepEqual(await download(box, seq), bodies[i]);
  });

  it('two phones sending to each other at the same moment stay apart', async () => {
    const aToB = randomBytes(32).toString('base64url');
    const bToA = randomBytes(32).toString('base64url');
    const sends = Array.from({ length: 10 }, (_, i) => [
      upload(aToB, Uint8Array.of(0xa, i)),
      upload(bToA, Uint8Array.of(0xb, i)),
    ]).flat();
    await Promise.all(sends);
    for (const [box, mark] of [
      [aToB, 0xa],
      [bToA, 0xb],
    ] as const) {
      const { packets } = await listed(box);
      assert.equal(packets.length, 10);
      for (const { seq } of packets) assert.equal((await download(box, seq))[0], mark);
    }
  });

  it('a delete racing new uploads never removes a packet the receiver had not seen', async () => {
    const box = randomBytes(32).toString('base64url');
    for (let i = 0; i < 5; i++) await upload(box, Uint8Array.of(1, i));
    const seen = Math.max(...(await listed(box)).packets.map((p) => p.seq));
    const [, ...late] = await Promise.all([
      http(`/v1/packets?upTo=${seen}`, { method: 'DELETE' }, box),
      ...Array.from({ length: 5 }, (_, i) => upload(box, Uint8Array.of(2, i))),
    ]);
    const after = await listed(box);
    assert.equal(after.delivered, seen);
    assert.deepEqual(
      after.packets.map((p) => p.seq),
      (late as number[]).sort((a, b) => a - b),
    );
  });
});

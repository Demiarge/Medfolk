import { secureChannel } from './channel';
import { MemoryStore } from './memory-store';
import { relayRound, type Limits, type PacketHeader } from './relay';
import { runSession } from './session';
import { answerOffer, shareLocal, stopLocal } from './sharing';
import { FakeRelay, fakeLink, hmac, sha, wire } from './testing';
import { SYNC_SCHEMA_VERSION } from './types';

const DAY = 86_400_000;
const EXPIRY = 10 * DAY;
const limits: Limits = { expiryMs: EXPIRY, maxPacketBytes: 60_000 };

let clockMs = 1_763_712_000_000;
const now = () => clockMs;
const advance = (ms = 60_000) => {
  clockMs += ms;
};

let relay: FakeRelay;
beforeEach(() => {
  relay = new FakeRelay(now, EXPIRY, limits.maxPacketBytes);
});

function phone(id: string) {
  return new MemoryStore(id, now, sha);
}

function shareBoth(x: MemoryStore, y: MemoryStore, profiles: string[]) {
  for (const [me, other] of [
    [x, y],
    [y, x],
  ] as const) {
    me.saveShares({
      upsert: profiles.map((profileId) => ({
        profileId,
        peerId: other.deviceId,
        state: 'active' as const,
        direction: me === x ? ('out' as const) : ('in' as const),
        profileName: profileId,
        notify: null,
        sharedAt: 0,
        backfillDone: true,
      })),
      remove: [],
      events: [],
    });
  }
}

/** Pairs every phone with every other one, sharing p1–p3. */
function mesh(...phones: MemoryStore[]) {
  for (const [i, x] of phones.entries()) {
    for (const y of phones.slice(i + 1)) shareBoth(x, y, ['p1', 'p2', 'p3']);
  }
}

/** x checks the relay for y: reads, settles, sends. */
async function round(x: MemoryStore, y: MemoryStore) {
  const read = (ref: string, offset: number, length: number) =>
    x.files.get(ref)?.slice(offset, offset + length) ?? null;
  const result = await relayRound(
    x,
    fakeLink(relay, x.deviceId, y.deviceId, read),
    y.deviceId,
    limits,
    now,
  );
  advance();
  return result;
}

/** A phone opening the app: one round with each of its peers. */
async function open(x: MemoryStore, ...peers: MemoryStore[]) {
  const results = [];
  for (const y of peers) results.push(await round(x, y));
  return results;
}

async function wifi(x: MemoryStore, y: MemoryStore) {
  const [cx, cy] = wire();
  const secrets = () => 'secret';
  const chX = secureChannel(cx, { me: x.deviceId, peerId: y.deviceId, secretFor: secrets, hmac });
  const chY = secureChannel(cy, { me: y.deviceId, peerId: x.deviceId, secretFor: secrets, hmac });
  return Promise.all([runSession(x, chX, y.deviceId, now), runSession(y, chY, x.deviceId, now)]);
}

const headers = (from: MemoryStore, to: MemoryStore) =>
  relay
    .snapshot(FakeRelay.boxId(from.deviceId, to.deviceId))
    .map((p) => JSON.parse(p.header) as PacketHeader);

describe('relay sync', () => {
  it('moves changes both ways between phones that are never online together', async () => {
    const a = phone('A');
    const b = phone('B');
    mesh(a, b);
    a.edit('profiles', 'p1', { name: 'Father' });
    b.edit('profiles', 'p2', { name: 'Mother' });
    await round(a, b);
    advance(DAY);
    const [rb] = await open(b, a);
    advance(DAY);
    const [ra] = await open(a, b);
    expect(rb?.received).toBe(1);
    expect(ra?.received).toBe(1);
    expect(a.get('profiles', 'p2')?.name).toBe('Mother');
    expect(b.get('profiles', 'p1')?.name).toBe('Father');
  });

  it('settles down: a synced pair stops uploading', async () => {
    const a = phone('A');
    const b = phone('B');
    mesh(a, b);
    a.edit('profiles', 'p1', { name: 'Father' });
    for (let i = 0; i < 3; i++) {
      await round(a, b);
      await round(b, a);
    }
    const quiet = [];
    for (let i = 0; i < 4; i++) quiet.push(...(await open(a, b)), ...(await open(b, a)));
    expect(quiet.map((r) => r.uploaded)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('both phones editing the same row while apart end with the newer edit', async () => {
    const a = phone('A');
    const b = phone('B');
    mesh(a, b);
    a.edit('price_entries', 'x', { pricePaidMinor: 7200 });
    await round(a, b);
    await round(b, a);
    advance(DAY);
    a.edit('price_entries', 'x', { pricePaidMinor: 6800 });
    advance(DAY);
    b.edit('price_entries', 'x', { pricePaidMinor: 6500 });
    await round(a, b);
    await round(b, a);
    await round(a, b);
    expect(a.get('price_entries', 'x')?.pricePaidMinor).toBe(6500);
    expect(b.get('price_entries', 'x')?.pricePaidMinor).toBe(6500);
    expect(a.get('price_entries', 'x')?.updatedAt).toBe(b.get('price_entries', 'x')?.updatedAt);
  });

  it('moves more rows than fit in one packet, in order', async () => {
    const a = phone('A');
    const b = phone('B');
    mesh(a, b);
    for (let i = 0; i < 1200; i++) a.edit('dose_logs', `d${i}`, { status: 'taken' });
    const [ra] = await open(a, b);
    expect(ra?.uploaded).toBeGreaterThan(3);
    await round(b, a);
    expect(b.count('dose_logs')).toBe(1200);
    expect(b.receivedSeq('A')).toBe(1200);
  });

  it('ignores a duplicated or replayed packet', async () => {
    const a = phone('A');
    const b = phone('B');
    mesh(a, b);
    a.edit('profiles', 'p1', { name: 'Father' });
    await round(a, b);
    const old = relay.snapshot(FakeRelay.boxId('A', 'B'));
    await round(b, a);
    // The profile is unshared and shared again; an old packet comes back.
    a.saveShares(stopLocal(a.shares('B').find((r) => r.profileId === 'p1')));
    await round(a, b);
    const unshare = relay.snapshot(FakeRelay.boxId('A', 'B'));
    await round(b, a);
    await round(a, b);
    expect(b.shares('A').some((r) => r.profileId === 'p1')).toBe(true); // waiting for keep/remove
    shareBoth(a, b, ['p1']);
    for (const p of [...old, ...unshare]) relay.replay(FakeRelay.boxId('A', 'B'), p);
    const [rb] = await open(b, a);
    expect(rb?.received).toBe(0);
    expect(rb?.events).toEqual([]);
    expect(b.shares('A').find((r) => r.profileId === 'p1')?.state).toBe('active');
  });

  it('fills a gap from a lost packet: the receiver asks, the sender resends', async () => {
    const a = phone('A');
    const b = phone('B');
    mesh(a, b);
    a.edit('medicines', 'm1', { name: 'Omeprazole' });
    await round(a, b);
    a.edit('medicines', 'm2', { name: 'Metformin' });
    await round(a, b);
    // The server loses the first packet.
    const box = relay.boxes.get(FakeRelay.boxId('A', 'B'))!;
    box.packets.delete(Math.min(...box.packets.keys()));
    await round(b, a);
    expect(b.get('medicines', 'm2')?.name).toBe('Metformin');
    expect(b.get('medicines', 'm1')).toBeUndefined();
    expect(b.receivedSeq('A')).toBe(0);
    expect(headers(b, a).some((h) => h.resend === 0)).toBe(true);
    await round(a, b);
    await round(b, a);
    expect(b.get('medicines', 'm1')?.name).toBe('Omeprazole');
    expect(b.receivedSeq('A')).toBe(2);
  });

  it('resends an expired packet once, then only pings until the phone answers', async () => {
    const a = phone('A');
    const b = phone('B');
    mesh(a, b);
    a.edit('profiles', 'p1', { name: 'Father' });
    await round(a, b);
    advance(EXPIRY + DAY);
    const [resend] = await open(a, b);
    expect(resend?.uploaded).toBe(1);
    expect(headers(a, b)[0]?.changes?.rows).toHaveLength(1);
    advance(EXPIRY + DAY);
    const [silent] = await open(a, b);
    expect(silent?.silent).toBe(true);
    expect(headers(a, b)).toEqual([expect.objectContaining({ ping: true })]);
    // New edits wait; nothing but the one ping is in the mailbox.
    a.edit('profiles', 'p2', { name: 'Mother' });
    advance(DAY);
    await open(a, b);
    expect(headers(a, b)).toHaveLength(1);
    expect(headers(a, b)[0]?.changes).toBeUndefined();
    // The ping expires: a new one replaces it.
    advance(EXPIRY);
    await open(a, b);
    expect(headers(a, b)).toEqual([expect.objectContaining({ ping: true })]);

    // B is back: it answers, A sends everything B missed.
    const [answer] = await open(b, a);
    expect(answer?.uploaded).toBe(1);
    const [woke] = await open(a, b);
    expect(woke?.silent).toBe(false);
    await open(b, a);
    expect(b.get('profiles', 'p1')?.name).toBe('Father');
    expect(b.get('profiles', 'p2')?.name).toBe('Mother');
  });

  it('a phone reading within the expiry never gets resends', async () => {
    const a = phone('A');
    const b = phone('B');
    mesh(a, b);
    for (let day = 0; day < 30; day++) {
      a.edit('dose_logs', `d${day}`, { status: 'taken' });
      await round(a, b);
      if (day % 7 === 0) await round(b, a);
      advance(DAY);
    }
    await round(b, a);
    expect(b.count('dose_logs')).toBe(30);
    const all = headers(a, b);
    expect(all.filter((h) => h.changes && h.changes.from < h.changes.to - 1)).toHaveLength(0);
  });

  it('shares cursors with Wi-Fi sync', async () => {
    const a = phone('A');
    const b = phone('B');
    mesh(a, b);
    for (let i = 0; i < 20; i++) a.edit('dose_logs', `d${i}`, { status: 'taken' });
    await wifi(a, b);
    const [ra] = await open(a, b);
    // Only the hello for a phone never heard from on this server; no rows again.
    expect(headers(a, b).flatMap((h) => h.changes?.rows ?? [])).toHaveLength(0);
    expect(ra?.uploaded).toBeLessThanOrEqual(1);

    a.edit('dose_logs', 'late', { status: 'taken' });
    await round(a, b);
    await round(b, a);
    expect(b.get('dose_logs', 'late')).toBeDefined();
    const [wa] = await wifi(a, b);
    expect(wa.received).toBe(0);
  });

  it('spreads a change through a middle phone to a third one', async () => {
    const a = phone('A');
    const b = phone('B');
    const c = phone('C');
    shareBoth(a, b, ['p1']);
    shareBoth(b, c, ['p1']);
    a.edit('medicines', 'm', { name: 'Amlodipine' });
    await open(a, b);
    await open(b, a, c);
    await open(c, b);
    expect(c.get('medicines', 'm')?.name).toBe('Amlodipine');
    c.edit('medicines', 'm', { name: 'Amlodipine 5 mg' });
    await open(c, b);
    await open(b, c, a);
    await open(a, b);
    expect(a.get('medicines', 'm')?.name).toBe('Amlodipine 5 mg');
  });

  it('four phones: one gets the change, two come back after more than the expiry', async () => {
    const a = phone('A');
    const b = phone('B');
    const c = phone('C');
    const d = phone('D');
    mesh(a, b, c, d);
    // Everyone has heard from everyone once.
    for (const x of [a, b, c, d]) await open(x, ...[a, b, c, d].filter((y) => y !== x));
    for (const x of [a, b, c, d]) await open(x, ...[a, b, c, d].filter((y) => y !== x));

    a.edit('medicines', 'm', { name: 'Insulin' });
    await open(a, b, c, d);
    await open(b, a, c, d);
    expect(b.get('medicines', 'm')?.name).toBe('Insulin');
    // C and D stay away 25 days; A and B keep opening the app.
    for (let day = 0; day < 25; day++) {
      advance(DAY);
      await open(a, b, c, d);
      await open(b, a, c, d);
    }
    for (const box of ['A>C', 'A>D', 'B>C', 'B>D']) {
      const waiting = relay.snapshot(box).map((p) => JSON.parse(p.header) as PacketHeader);
      expect(waiting.length).toBeLessThanOrEqual(1);
      expect(waiting.every((h) => h.ping && !h.changes)).toBe(true);
    }
    for (let i = 0; i < 3; i++) {
      await open(c, a, b, d);
      await open(d, a, b, c);
      await open(a, b, c, d);
      await open(b, a, c, d);
    }
    expect(c.get('medicines', 'm')?.name).toBe('Insulin');
    expect(d.get('medicines', 'm')?.name).toBe('Insulin');
  });

  it('offers, accepts, backfills and unshares a profile over the relay', async () => {
    const a = phone('A');
    const b = phone('B');
    for (let i = 0; i < 50; i++) a.edit('dose_logs', `d${i}`, { status: 'taken', profileId: 'p9' });
    a.edit('profiles', 'p9', { name: 'Grandma' });
    a.saveShares(shareLocal(undefined, 'p9', 'B', 'Grandma', now()));
    await round(a, b);
    const [offer] = await open(b, a);
    expect(offer?.events).toEqual([{ kind: 'offered', profileId: 'p9', name: 'Grandma' }]);
    expect(b.count('dose_logs')).toBe(0);

    b.saveShares(answerOffer(b.shares('A')[0]!, true, now()));
    await round(b, a);
    const [accepted] = await open(a, b);
    expect(accepted?.events).toEqual([{ kind: 'accepted', profileId: 'p9' }]);
    await round(b, a);
    expect(b.count('dose_logs')).toBe(50);
    expect(b.get('profiles', 'p9')?.name).toBe('Grandma');
    await round(a, b);
    expect(a.shares('B')[0]?.backfillDone).toBe(true);
    expect(b.shares('A')[0]?.notify).toBeNull();

    a.saveShares(stopLocal(a.shares('B')[0]));
    await round(a, b);
    const [stopped] = await open(b, a);
    expect(stopped?.events[0]).toMatchObject({ kind: 'unshared', askKeepOrRemove: true });
    await round(a, b);
    expect(a.shares('B')).toEqual([]);
  });

  it('sends a whole backfill again when one of its packets was lost', async () => {
    const a = phone('A');
    const b = phone('B');
    for (let i = 0; i < 600; i++) a.edit('dose_logs', `d${i}`, { status: 'taken' });
    a.edit('profiles', 'p2', { name: 'Mother' });
    shareBoth(a, b, ['p2']);
    await round(a, b);
    await round(b, a);
    expect(b.receivedSeq('A')).toBe(601);
    expect(b.count('dose_logs')).toBe(0);

    // p1 is shared now: its history goes as a backfill, one packet of which is lost.
    shareBoth(a, b, ['p1']);
    a.saveShares({
      upsert: a.shares('B').map((r) => ({ ...r, backfillDone: r.profileId !== 'p1' })),
      remove: [],
      events: [],
    });
    await round(a, b);
    const box = relay.boxes.get('A>B')!;
    expect(box.packets.size).toBeGreaterThan(1);
    box.packets.delete(Math.min(...box.packets.keys()));
    await round(b, a);
    expect(b.count('dose_logs')).toBeLessThan(600);
    await round(a, b);
    expect(a.shares('B').find((r) => r.profileId === 'p1')?.backfillDone).toBe(false);
    await round(b, a);
    await round(a, b);
    expect(b.count('dose_logs')).toBe(600);
    expect(a.shares('B').find((r) => r.profileId === 'p1')?.backfillDone).toBe(true);
  });

  it('stops at a schema mismatch and goes on once versions match', async () => {
    const a = phone('A');
    const b = phone('B');
    mesh(a, b);
    const foreign = {
      v: 1,
      schema: SYNC_SCHEMA_VERSION + 1,
      from: 'A',
      n: 1,
      ack: 0,
      got: 0,
      ping: true,
    };
    relay.put('A>B', { header: JSON.stringify(foreign), body: null });
    const [rb] = await open(b, a);
    expect(rb?.mismatch).toBe(true);
    expect(relay.snapshot('A>B')).toHaveLength(1); // left for later
    expect(headers(b, a)).toEqual([expect.objectContaining({ ping: true })]);
    b.edit('profiles', 'p2', { name: 'Mother' });
    const [again] = await open(b, a);
    expect(again?.uploaded).toBe(0);

    // A is updated: its packets match again and B sends everything.
    const [ra] = await open(a, b);
    expect(ra?.heard).toBe(true);
    const [rb2] = await open(b, a);
    expect(rb2?.mismatch).toBe(false);
    await open(a, b);
    expect(a.get('profiles', 'p2')?.name).toBe('Mother');
  });

  it('pulls a missing file in chunks, and asks again when a chunk expired', async () => {
    const a = phone('A');
    const b = phone('B');
    mesh(a, b);
    const data = 'x'.repeat(130_000);
    a.files.set('ph1', data);
    a.edit('photos', 'ph1', { sha256: sha(data) });
    await round(a, b);
    await round(b, a); // row arrives, B asks for the file
    expect(headers(b, a).some((h) => h.need?.includes('ph1'))).toBe(true);
    await round(a, b);
    const chunks = headers(a, b).filter((h) => h.file);
    expect(chunks.map((h) => h.file?.index)).toEqual([0, 1, 2]);
    // One chunk is lost; B keeps the rest and asks again after the expiry.
    const box = relay.boxes.get('A>B')!;
    box.packets.delete([...box.packets.keys()].sort()[1]!);
    const [partial] = await open(b, a);
    expect(partial?.photosReceived).toBe(0);
    advance(EXPIRY + DAY);
    await open(b, a);
    await open(a, b);
    const [done] = await open(b, a);
    expect(done?.photosReceived).toBe(1);
    expect(b.files.get('ph1')).toBe(data);
  });

  it('reports an unreachable server and picks up where it left off', async () => {
    const a = phone('A');
    const b = phone('B');
    mesh(a, b);
    a.edit('profiles', 'p1', { name: 'Father' });
    relay.down = true;
    const [down] = await open(a, b);
    expect(down?.error).toBe('offline');
    relay.down = false;
    await open(a, b);
    await open(b, a);
    expect(b.get('profiles', 'p1')?.name).toBe('Father');
  });

  it('after a restore, the phone pulls everything again', async () => {
    const a = phone('A');
    const b = phone('B');
    mesh(a, b);
    for (let i = 0; i < 5; i++) a.edit('dose_logs', `d${i}`, { status: 'taken' });
    await round(a, b);
    await round(b, a);
    expect(b.receivedSeq('A')).toBe(5);
    b.clearCursors();
    a.edit('dose_logs', 'd5', { status: 'taken' });
    await round(a, b);
    await round(b, a); // gap: asks from 0
    await round(a, b);
    await round(b, a);
    expect(b.receivedSeq('A')).toBe(6);
  });
});

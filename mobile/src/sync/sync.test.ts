import { secureChannel } from './channel';
import { formatHlc } from './hlc';
import { MemoryStore } from './memory-store';
import { shouldApply } from './merge';
import { runSession, SyncError } from './session';
import { answerOffer, settleUnshared, shareLocal, stopLocal } from './sharing';
import { hmac, sha, wire } from './testing';
import type { LineConnection } from './types';

let clockMs = 1_763_712_000_000;
const now = () => clockMs;
const advance = (ms = 1000) => {
  clockMs += ms;
};

function phone(id: string) {
  return new MemoryStore(id, now, sha);
}

const SECRET = 'a1b2c3d4';

/** Shares the given profiles between two phones as if accepted long ago. */
function shareBoth(x: MemoryStore, y: MemoryStore, profiles: string[]) {
  for (const [me, other] of [
    [x, y],
    [y, x],
  ] as const) {
    for (const profileId of profiles) {
      me.saveShares({
        upsert: [
          {
            profileId,
            peerId: other.deviceId,
            state: 'active',
            direction: me === x ? 'out' : 'in',
            profileName: profileId,
            notify: null,
            sharedAt: 0,
            backfillDone: true,
          },
        ],
        remove: [],
        events: [],
      });
    }
  }
}

// The older tests are about merging, not sharing: they share p1–p3 unless told not to.
async function sync(x: MemoryStore, y: MemoryStore, autoShare = true) {
  if (autoShare && x.shares(y.deviceId).length === 0) shareBoth(x, y, ['p1', 'p2', 'p3']);
  const [cx, cy] = wire();
  const secrets = (id: string) => (id === x.deviceId || id === y.deviceId ? SECRET : null);
  const chX = secureChannel(cx, { me: x.deviceId, peerId: y.deviceId, secretFor: secrets, hmac });
  const chY = secureChannel(cy, { me: y.deviceId, peerId: x.deviceId, secretFor: secrets, hmac });
  return Promise.all([runSession(x, chX, y.deviceId), runSession(y, chY, x.deviceId)]);
}

describe('merge rule', () => {
  const v = (ms: number, counter: number, by: string) => ({
    updatedAt: formatHlc({ wallMs: ms, counter }),
    updatedBy: by,
  });

  it('applies when there is no local row or the remote one is newer', () => {
    expect(shouldApply(undefined, v(1, 0, 'a'))).toBe(true);
    expect(shouldApply(v(1, 0, 'a'), v(2, 0, 'b'))).toBe(true);
    expect(shouldApply(v(2, 0, 'a'), v(1, 9, 'b'))).toBe(false);
  });

  it('breaks exact ties by device id, the same way on both phones', () => {
    expect(shouldApply(v(1, 0, 'a'), v(1, 0, 'b'))).toBe(true);
    expect(shouldApply(v(1, 0, 'b'), v(1, 0, 'a'))).toBe(false);
  });

  it('ignores the same version arriving again', () => {
    expect(shouldApply(v(1, 0, 'a'), v(1, 0, 'a'))).toBe(false);
  });
});

describe('sync session', () => {
  it('copies new rows both ways', async () => {
    const a = phone('A');
    const b = phone('B');
    a.edit('profiles', 'p1', { name: 'Father' });
    b.edit('profiles', 'p2', { name: 'Mother' });
    const [ra, rb] = await sync(a, b);
    expect(a.get('profiles', 'p2')?.name).toBe('Mother');
    expect(b.get('profiles', 'p1')?.name).toBe('Father');
    expect(ra.received).toBe(1);
    expect(rb.received).toBe(1);
  });

  it('keeps the newer edit of the same row on both phones', async () => {
    const a = phone('A');
    const b = phone('B');
    a.edit('price_entries', 'x', { pricePaidMinor: 7200 });
    await sync(a, b);
    advance();
    a.edit('price_entries', 'x', { pricePaidMinor: 6800 });
    advance();
    b.edit('price_entries', 'x', { pricePaidMinor: 6500 });
    await sync(a, b);
    expect(a.get('price_entries', 'x')?.pricePaidMinor).toBe(6500);
    expect(b.get('price_entries', 'x')?.pricePaidMinor).toBe(6500);
  });

  it('a newer delete wins and an older delete loses', async () => {
    const a = phone('A');
    const b = phone('B');
    a.edit('medicines', 'm', { name: 'Omeprazole' });
    await sync(a, b);
    advance();
    b.edit('medicines', 'm', { name: 'Omeprazole' }, true);
    await sync(a, b);
    expect(a.get('medicines', 'm')?.deletedAt).not.toBeNull();

    advance();
    a.edit('medicines', 'm', { name: 'Omeprazole 20 mg' });
    await sync(a, b);
    expect(b.get('medicines', 'm')?.deletedAt).toBeNull();
    expect(b.get('medicines', 'm')?.name).toBe('Omeprazole 20 mg');
  });

  it('two phones marking the same dose end with one log', async () => {
    const a = phone('A');
    const b = phone('B');
    const id = 'm1|2026-11-21|morning';
    a.edit('dose_logs', id, { status: 'taken' });
    b.edit('dose_logs', id, { status: 'taken' });
    await sync(a, b);
    expect(a.count('dose_logs')).toBe(1);
    expect(b.count('dose_logs')).toBe(1);
    expect(a.get('dose_logs', id)?.updatedBy).toBe(b.get('dose_logs', id)?.updatedBy);
  });

  it('spreads changes through a third phone, even older ones', async () => {
    const a = phone('A');
    const b = phone('B');
    const c = phone('C');
    a.edit('profiles', 'p1', { name: 'Father' }); // made early on A
    advance();
    c.edit('profiles', 'p3', { name: 'Me' });
    await sync(b, c); // B and C sync first
    await sync(a, b); // A's older row reaches B after B already synced with C
    await sync(b, c);
    expect(c.get('profiles', 'p1')?.name).toBe('Father');
    expect(a.get('profiles', 'p3')?.name).toBe('Me');
  });

  it('a repeat sync with nothing new changes nothing', async () => {
    const a = phone('A');
    const b = phone('B');
    a.edit('profiles', 'p1', { name: 'Father' });
    await sync(a, b);
    const [ra, rb] = await sync(a, b);
    expect(ra.received + rb.received).toBe(0);
    expect(b.count('profiles')).toBe(1);
  });

  it('sends only rows changed since the last sync', async () => {
    const a = phone('A');
    const b = phone('B');
    a.edit('profiles', 'p1', { name: 'Father' });
    a.edit('profiles', 'p2', { name: 'Mother' });
    await sync(a, b);
    advance();
    a.edit('profiles', 'p2', { name: 'Mother ❤' });
    const [ra] = await sync(a, b);
    expect(ra.sent).toBe(1);
    expect(b.get('profiles', 'p2')?.name).toBe('Mother ❤');
  });

  it('moves more rows than one batch', async () => {
    const a = phone('A');
    const b = phone('B');
    for (let i = 0; i < 450; i++) a.edit('dose_logs', `d${i}`, { status: 'taken' });
    await sync(a, b);
    expect(b.count('dose_logs')).toBe(450);
  });

  it('transfers missing photo files and verifies them', async () => {
    const a = phone('A');
    const b = phone('B');
    const data = 'x'.repeat(130_000); // three chunks
    a.files.set('ph1', data);
    a.edit('photos', 'ph1', { sha256: sha(data) });
    const [, rb] = await sync(a, b);
    expect(b.files.get('ph1')).toBe(data);
    expect(rb.photosReceived).toBe(1);
  });
});

describe('hello extras', () => {
  it('passes the sync server address both ways', async () => {
    const a = phone('A');
    const b = phone('B');
    shareBoth(a, b, ['p1']);
    const [cx, cy] = wire();
    const secrets = () => SECRET;
    const chA = secureChannel(cx, { me: 'A', peerId: 'B', secretFor: secrets, hmac });
    const chB = secureChannel(cy, { me: 'B', peerId: 'A', secretFor: secrets, hmac });
    const heardByB: string[] = [];
    const heardByA: string[] = [];
    await Promise.all([
      runSession(a, chA, 'B', now, {
        relay: 'https://relay.example.org',
        onRelay: (r) => heardByA.push(r),
      }),
      runSession(b, chB, 'A', now, { onRelay: (r) => heardByB.push(r) }),
    ]);
    expect(heardByB).toEqual(['https://relay.example.org']);
    expect(heardByA).toEqual([]);
  });
});

describe('secure channel', () => {
  it('drops messages signed with the wrong secret', async () => {
    const [cx, cy] = wire();
    const x = secureChannel(cx, { me: 'A', peerId: 'B', secretFor: () => 'right', hmac });
    const y = secureChannel(cy, { me: 'B', secretFor: () => 'wrong', hmac });
    const got = jest.fn();
    const closed = jest.fn();
    y.onMessage(got);
    y.onClose(closed);
    x.send({ type: 'ack', seq: 1 });
    await new Promise((r) => setTimeout(r, 0));
    expect(got).not.toHaveBeenCalled();
    expect(closed).toHaveBeenCalled();
  });

  it('rejects devices it is not paired with', async () => {
    const [cx, cy] = wire();
    const x = secureChannel(cx, { me: 'Z', peerId: 'B', secretFor: () => SECRET, hmac });
    const y = secureChannel(cy, {
      me: 'B',
      secretFor: (id) => (id === 'A' ? SECRET : null),
      hmac,
    });
    const got = jest.fn();
    y.onMessage(got);
    x.send({ type: 'ack', seq: 1 });
    await new Promise((r) => setTimeout(r, 0));
    expect(got).not.toHaveBeenCalled();
  });

  it('rejects a replayed message', async () => {
    const [cx, cy] = wire();
    const lines: string[] = [];
    cx.onLine(() => undefined);
    const tap: LineConnection = { ...cx, send: (l) => (lines.push(l), cx.send(l)) };
    const x = secureChannel(tap, { me: 'A', peerId: 'B', secretFor: () => SECRET, hmac });
    const y = secureChannel(cy, { me: 'B', secretFor: () => SECRET, hmac });
    const got = jest.fn();
    y.onMessage(got);
    x.send({ type: 'ack', seq: 1 });
    await new Promise((r) => setTimeout(r, 0));
    cx.send(lines[0]!);
    await new Promise((r) => setTimeout(r, 0));
    expect(got).toHaveBeenCalledTimes(1);
  });

  it('refuses to sync with a different schema version', async () => {
    const a = phone('A');
    const [cx, cy] = wire();
    const chA = secureChannel(cx, { me: 'A', peerId: 'B', secretFor: () => SECRET, hmac });
    const chB = secureChannel(cy, { me: 'B', peerId: 'A', secretFor: () => SECRET, hmac });
    chB.send({ type: 'hello', deviceId: 'B', schema: 999, after: 0 });
    await expect(runSession(a, chA, 'B')).rejects.toEqual(new SyncError('schema'));
  });
});

describe('per-profile sharing', () => {
  const offer = (from: MemoryStore, to: MemoryStore, profileId: string, name = profileId) =>
    from.saveShares(
      shareLocal(
        from.shares(to.deviceId).find((r) => r.profileId === profileId),
        profileId,
        to.deviceId,
        name,
        now(),
      ),
    );
  const row = (store: MemoryStore, peer: MemoryStore, profileId: string) =>
    store.shares(peer.deviceId).find((r) => r.profileId === profileId);

  it('sends only shared profiles, and only the pharmacy names they use', async () => {
    const a = phone('A');
    const b = phone('B');
    shareBoth(a, b, ['p1']);
    a.edit('profiles', 'p1', { name: 'Father' });
    a.edit('profiles', 'p2', { name: 'Mother' });
    a.edit('medicines', 'm1', { profileId: 'p1', name: 'Napa' });
    a.edit('medicines', 'm2', { profileId: 'p2', name: 'Seclo' });
    a.edit('pharmacies', 'pharmacy:lazz', { name: 'Lazz' });
    a.edit('pharmacies', 'pharmacy:tamanna', { name: 'Tamanna' });
    a.edit('price_entries', 'x1', { profileId: 'p1', pharmacyId: 'pharmacy:lazz' });
    a.edit('price_entries', 'x2', { profileId: 'p2', pharmacyId: 'pharmacy:tamanna' });
    await sync(a, b, false);
    expect(b.get('profiles', 'p1')).toBeDefined();
    expect(b.get('medicines', 'm1')).toBeDefined();
    expect(b.get('profiles', 'p2')).toBeUndefined();
    expect(b.get('medicines', 'm2')).toBeUndefined();
    expect(b.get('price_entries', 'x2')).toBeUndefined();
    expect(b.get('pharmacies', 'pharmacy:lazz')).toBeDefined();
    expect(b.get('pharmacies', 'pharmacy:tamanna')).toBeUndefined();
  });

  it('ignores incoming rows of profiles not shared with the sender', async () => {
    const a = phone('A');
    const b = phone('B');
    shareBoth(a, b, ['p1']);
    // B thinks p2 is shared as well; A must still refuse it.
    b.saveShares({
      upsert: [{ ...row(b, a, 'p1')!, profileId: 'p2' }],
      remove: [],
      events: [],
    });
    b.edit('profiles', 'p2', { name: 'Not for A' });
    b.edit('profiles', 'p1', { name: 'Father' });
    const [ra] = await sync(a, b, false);
    expect(a.get('profiles', 'p2')).toBeUndefined();
    expect(a.get('profiles', 'p1')?.name).toBe('Father');
    expect(ra.ignored).toBe(1);
  });

  it('offer, accept, then the whole history moves, deletes included', async () => {
    const a = phone('A');
    const b = phone('B');
    shareBoth(a, b, ['p1']);
    a.edit('profiles', 'p2', { name: 'Mother' });
    a.edit('medicines', 'old', { profileId: 'p2', name: 'Old' }, true);
    a.edit('dose_logs', 'd1', { profileId: 'p2', status: 'taken' });
    await sync(a, b, false); // cursors move past p2's rows; none of them go yet
    expect(b.get('profiles', 'p2')).toBeUndefined();

    offer(a, b, 'p2', 'Mother');
    const [, rb] = await sync(a, b, false);
    expect(rb.events).toEqual([{ kind: 'offered', profileId: 'p2', name: 'Mother' }]);
    expect(row(b, a, 'p2')?.state).toBe('offer_in');
    expect(b.get('profiles', 'p2')).toBeUndefined();

    b.saveShares(answerOffer(row(b, a, 'p2')!, true, now()));
    const [ra, rb2] = await sync(a, b, false);
    expect(ra.events).toEqual([{ kind: 'accepted', profileId: 'p2' }]);
    expect(rb2.sharesChanged).toBe(true);
    await sync(a, b, false); // the backfill session
    expect(b.get('profiles', 'p2')?.name).toBe('Mother');
    expect(b.get('medicines', 'old')?.deletedAt).not.toBeNull();
    expect(b.get('dose_logs', 'd1')).toBeDefined();
    expect(row(a, b, 'p2')).toMatchObject({ state: 'active', backfillDone: true, notify: null });
    expect(row(b, a, 'p2')).toMatchObject({ state: 'active', notify: null });

    advance();
    b.edit('dose_logs', 'd2', { profileId: 'p2', status: 'taken' });
    await sync(a, b, false);
    expect(a.get('dose_logs', 'd2')).toBeDefined();
  });

  it('a declined offer changes nothing on either phone', async () => {
    const a = phone('A');
    const b = phone('B');
    a.edit('profiles', 'p2', { name: 'Mother' });
    offer(a, b, 'p2', 'Mother');
    await sync(a, b, false);
    b.saveShares(answerOffer(row(b, a, 'p2')!, false, now()));
    const [ra] = await sync(a, b, false);
    expect(ra.events).toEqual([{ kind: 'declined', profileId: 'p2', name: 'Mother' }]);
    expect(a.shares('B')).toEqual([]);
    expect(b.shares('A')).toEqual([]);
    await sync(a, b, false);
    expect(b.get('profiles', 'p2')).toBeUndefined();
  });

  it('both phones offering the same profile counts as yes', async () => {
    const a = phone('A');
    const b = phone('B');
    a.edit('profiles', 'p1', { name: 'Father' });
    offer(a, b, 'p1');
    offer(b, a, 'p1');
    await sync(a, b, false);
    await sync(a, b, false);
    await sync(a, b, false);
    expect(row(a, b, 'p1')?.state).toBe('active');
    expect(row(b, a, 'p1')?.state).toBe('active');
    expect(b.get('profiles', 'p1')?.name).toBe('Father');
  });

  it('unshare and keep: the copy stays, new edits stop', async () => {
    const a = phone('A');
    const b = phone('B');
    shareBoth(a, b, ['p1']);
    a.edit('profiles', 'p1', { name: 'Father' });
    await sync(a, b, false);
    a.saveShares(stopLocal(row(a, b, 'p1')));
    const [, rb] = await sync(a, b, false);
    expect(rb.events).toEqual([
      { kind: 'unshared', profileId: 'p1', name: 'p1', askKeepOrRemove: true },
    ]);
    expect(a.shares('B')).toEqual([]);
    b.saveShares(settleUnshared(row(b, a, 'p1')!));
    advance();
    a.edit('profiles', 'p1', { name: 'Father (new)' });
    await sync(a, b, false);
    expect(b.get('profiles', 'p1')?.name).toBe('Father');
  });

  it('unshare and remove: gone here only, and back if shared again', async () => {
    const a = phone('A');
    const b = phone('B');
    shareBoth(a, b, ['p1']);
    a.edit('profiles', 'p1', { name: 'Father' });
    a.edit('medicines', 'm1', { name: 'Napa' });
    await sync(a, b, false);
    a.saveShares(stopLocal(row(a, b, 'p1')));
    await sync(a, b, false);
    b.saveShares(settleUnshared(row(b, a, 'p1')!));
    b.removeProfileLocally('p1');
    expect(b.count('medicines', true)).toBe(0);
    await sync(a, b, false);
    expect(a.get('medicines', 'm1')?.deletedAt).toBeNull();

    offer(a, b, 'p1', 'Father');
    await sync(a, b, false);
    b.saveShares(answerOffer(row(b, a, 'p1')!, true, now()));
    await sync(a, b, false);
    await sync(a, b, false);
    expect(b.get('medicines', 'm1')?.deletedAt).toBeNull();
    expect(b.get('profiles', 'p1')?.deletedAt).toBeNull();
  });

  it('relays a profile through a third phone that shares it on', async () => {
    const a = phone('A');
    const b = phone('B');
    const c = phone('C');
    shareBoth(a, b, ['p1']);
    shareBoth(b, c, ['p1']);
    a.edit('profiles', 'p1', { name: 'Father' });
    a.edit('profiles', 'p2', { name: 'Mother' });
    await sync(a, b, false);
    await sync(b, c, false);
    expect(c.get('profiles', 'p1')?.name).toBe('Father');
    expect(c.get('profiles', 'p2')).toBeUndefined();
    advance();
    c.edit('dose_logs', 'd1', { profileId: 'p1', status: 'taken' });
    await sync(b, c, false);
    await sync(a, b, false);
    expect(a.get('dose_logs', 'd1')).toBeDefined();
  });

  it('spreads who-has-it rows, but never sends a removal request to its target', async () => {
    const a = phone('A');
    const b = phone('B');
    const c = phone('C');
    shareBoth(a, b, ['p1']);
    shareBoth(b, c, ['p1']);
    a.edit('profiles', 'p1', { name: 'Father' });
    a.edit('profile_holders', 'p1:A', { deviceId: 'A', deviceName: 'A', links: '["B"]' });
    c.edit('profile_holders', 'p1:C', { deviceId: 'C', deviceName: 'C', links: '["B"]' });
    await sync(b, c, false);
    await sync(a, b, false);
    await sync(b, c, false);
    expect(a.get('profile_holders', 'p1:C')?.deviceName).toBe('C');
    expect(c.get('profile_holders', 'p1:A')?.deviceName).toBe('A');

    a.edit('removal_requests', 'r1', { targetId: 'C', askedId: 'B', byId: 'A', byName: 'A' });
    await sync(a, b, false);
    await sync(b, c, false);
    expect(b.get('removal_requests', 'r1')?.askedId).toBe('B');
    expect(c.get('removal_requests', 'r1')).toBeUndefined();

    // A later phone that shares with B gets it in the backfill, C still doesn't.
    const d = phone('D');
    shareBoth(b, d, ['p1']);
    await sync(b, d, false);
    expect(d.get('removal_requests', 'r1')).toBeDefined();
    await sync(c, d, false);
    expect(c.get('removal_requests', 'r1')).toBeUndefined();
  });

  it('sends files only for shared profiles', async () => {
    const a = phone('A');
    const b = phone('B');
    shareBoth(a, b, ['p1']);
    a.files.set('f1', 'one');
    a.files.set('f2', 'two');
    a.edit('photos', 'f1', { profileId: 'p1', sha256: sha('one') });
    a.edit('photos', 'f2', { profileId: 'p2', sha256: sha('two') });
    await sync(a, b, false);
    expect(b.files.get('f1')).toBe('one');
    expect(b.files.has('f2')).toBe(false);
    expect(await a.readPhoto('B', 'f2')).toBeNull();
  });
});

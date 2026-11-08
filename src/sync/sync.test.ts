import { secureChannel } from './channel';
import { formatHlc } from './hlc';
import { MemoryStore } from './memory-store';
import { shouldApply } from './merge';
import { runSession, SyncError } from './session';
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

async function sync(x: MemoryStore, y: MemoryStore) {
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
    a.edit('profiles', 'p1', { name: 'Abbu' });
    b.edit('profiles', 'p2', { name: 'Ammu' });
    const [ra, rb] = await sync(a, b);
    expect(a.get('profiles', 'p2')?.name).toBe('Ammu');
    expect(b.get('profiles', 'p1')?.name).toBe('Abbu');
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
    a.edit('profiles', 'p1', { name: 'Abbu' }); // made early on A
    advance();
    c.edit('profiles', 'p3', { name: 'Me' });
    await sync(b, c); // B and C sync first
    await sync(a, b); // A's older row reaches B after B already synced with C
    await sync(b, c);
    expect(c.get('profiles', 'p1')?.name).toBe('Abbu');
    expect(a.get('profiles', 'p3')?.name).toBe('Me');
  });

  it('a repeat sync with nothing new changes nothing', async () => {
    const a = phone('A');
    const b = phone('B');
    a.edit('profiles', 'p1', { name: 'Abbu' });
    await sync(a, b);
    const [ra, rb] = await sync(a, b);
    expect(ra.received + rb.received).toBe(0);
    expect(b.count('profiles')).toBe(1);
  });

  it('sends only rows changed since the last sync', async () => {
    const a = phone('A');
    const b = phone('B');
    a.edit('profiles', 'p1', { name: 'Abbu' });
    a.edit('profiles', 'p2', { name: 'Ammu' });
    await sync(a, b);
    advance();
    a.edit('profiles', 'p2', { name: 'Ammu ❤' });
    const [ra] = await sync(a, b);
    expect(ra.sent).toBe(1);
    expect(b.get('profiles', 'p2')?.name).toBe('Ammu ❤');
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

import {
  codeKey,
  commitFor,
  isPairingLine,
  parseQr,
  PairError,
  type SharedProfile,
  proofFor,
  runPairing,
  type PairCrypto,
  type PairHello,
} from './pairing';
import { fnv, hmac, wire } from './testing';

function fakeCrypto(): PairCrypto & { live: () => number } {
  const pubs = new Map<number, string>();
  let next = 1;
  return {
    hmac,
    keyPair() {
      const id = next++;
      const publicKey = `pub-${Math.random().toString(36).slice(2)}`;
      pubs.set(id, publicKey);
      return { id, publicKey };
    },
    shared(id, peer) {
      const mine = pubs.get(id);
      if (!mine) throw new Error('used');
      pubs.delete(id);
      return fnv([mine, peer].sort().join('|'));
    },
    forget: (id) => void pubs.delete(id),
    live: () => pubs.size,
  };
}

const TOKEN = 'ab'.repeat(16);
const yes = () => Promise.resolve(true);
const no = () => Promise.resolve(false);

function pairUp(opts: {
  hostKeys?: { qr?: string; code?: string };
  method?: 'qr' | 'code';
  guestKey?: string;
  hostConfirm?: (peer: string, theirs: SharedProfile[], mine: SharedProfile[]) => Promise<boolean>;
  guestConfirm?: (peer: string, theirs: SharedProfile[], mine: SharedProfile[]) => Promise<boolean>;
  hostShare?: SharedProfile[];
  guestShare?: SharedProfile[];
  hostRelay?: string;
}) {
  const [h, g] = wire();
  const hostCrypto = fakeCrypto();
  const guestCrypto = fakeCrypto();
  const host = runPairing({
    role: 'host',
    conn: h,
    me: { id: 'host-id', name: 'Mother phone' },
    nonce: 'n-host',
    crypto: hostCrypto,
    keys: opts.hostKeys ?? { qr: TOKEN, code: codeKey('123456') },
    share: opts.hostShare ?? [{ id: 'p1', name: 'Father' }],
    relay: opts.hostRelay,
    confirm: opts.hostConfirm ?? yes,
  });
  const guest = runPairing({
    role: 'guest',
    conn: g,
    me: { id: 'guest-id', name: 'My phone' },
    nonce: 'n-guest',
    crypto: guestCrypto,
    method: opts.method ?? 'qr',
    key: opts.guestKey ?? TOKEN,
    share: opts.guestShare ?? [],
    confirm: opts.guestConfirm ?? yes,
  });
  return { host, guest, hostCrypto, guestCrypto };
}

describe('pairing', () => {
  it('pairs with the QR token and both sides get the same secret', async () => {
    const { host, guest, hostCrypto, guestCrypto } = pairUp({});
    const [a, b] = await Promise.all([host, guest]);
    expect(a.peerId).toBe('guest-id');
    expect(a.peerName).toBe('My phone');
    expect(b.peerId).toBe('host-id');
    expect(a.secret).toBe(b.secret);
    expect(hostCrypto.live()).toBe(0);
    expect(guestCrypto.live()).toBe(0);
  });

  it('pairs with the 6-digit code, ignoring spaces', async () => {
    const { host, guest } = pairUp({ method: 'code', guestKey: codeKey('123 456') });
    const [a, b] = await Promise.all([host, guest]);
    expect(a.secret).toBe(b.secret);
  });

  it('gives different secrets to different pairings', async () => {
    const first = await pairUp({}).host;
    const second = await pairUp({}).host;
    expect(first.secret).not.toBe(second.secret);
  });

  it('fails on a wrong code', async () => {
    const { host, guest } = pairUp({ method: 'code', guestKey: codeKey('000000') });
    await expect(host).rejects.toEqual(new PairError('wrong-code'));
    await expect(guest).rejects.toBeInstanceOf(PairError);
  });

  it('fails when the host is not offering that method', async () => {
    const { host, guest } = pairUp({ hostKeys: { code: codeKey('123456') } });
    await expect(host).rejects.toEqual(new PairError('wrong-code'));
    await expect(guest).rejects.toEqual(new PairError('wrong-code'));
  });

  it('fails if either person taps Not now', async () => {
    for (const [hostConfirm, guestConfirm] of [
      [no, yes],
      [yes, no],
    ]) {
      const { host, guest } = pairUp({ hostConfirm, guestConfirm });
      await expect(host).rejects.toBeInstanceOf(PairError);
      await expect(guest).rejects.toBeInstanceOf(PairError);
    }
  });

  it('rejects a reveal that does not match the commitment', async () => {
    const [h, g] = wire();
    const host = runPairing({
      role: 'host',
      conn: h,
      me: { id: 'host-id', name: 'Host' },
      nonce: 'n1',
      crypto: fakeCrypto(),
      keys: { qr: TOKEN },
      share: [],
      confirm: yes,
    });
    const base = { id: 'evil', name: 'Evil', nonce: 'x', pub: 'p' };
    const committed: PairHello = { type: 'pair', ...base, proof: proofFor(hmac, TOKEN, base) };
    const other = { ...base, nonce: 'y' };
    const swapped: PairHello = { type: 'pair', ...other, proof: proofFor(hmac, TOKEN, other) };
    g.onLine(() => g.send(JSON.stringify(swapped)));
    g.send(JSON.stringify({ type: 'pairStart', method: 'qr', commit: commitFor(hmac, committed) }));
    await expect(host).rejects.toEqual(new PairError('wrong-code'));
  });

  it('tells pairing lines apart from sync envelopes', () => {
    expect(isPairingLine(JSON.stringify({ type: 'pairStart', method: 'qr', commit: 'c' }))).toBe(
      true,
    );
    expect(isPairingLine(JSON.stringify({ from: 'x', n: 0, body: {}, mac: 'm' }))).toBe(false);
    expect(isPairingLine('nope')).toBe(false);
  });

  it('parses only valid QR payloads', () => {
    const ok = { v: 1, id: 'a', name: 'A', host: '192.168.0.5', port: 4000, token: TOKEN };
    expect(parseQr(JSON.stringify(ok))).toEqual(ok);
    expect(parseQr(JSON.stringify({ ...ok, token: 'short' }))).toBeNull();
    expect(parseQr(JSON.stringify({ ...ok, v: 2 }))).toBeNull();
    expect(parseQr('https://example.com')).toBeNull();
  });

  it('exchanges the shared profiles and shows both lists before Allow', async () => {
    const seen: string[] = [];
    const { host, guest } = pairUp({
      hostShare: [{ id: 'p1', name: 'Father' }],
      guestShare: [{ id: 'p9', name: 'Alex' }],
      hostConfirm: async (_peer, theirs, mine) => {
        seen.push(`host sees ${theirs.map((p) => p.name)} / ${mine.map((p) => p.name)}`);
        return true;
      },
      guestConfirm: async (_peer, theirs, mine) => {
        seen.push(`guest sees ${theirs.map((p) => p.name)} / ${mine.map((p) => p.name)}`);
        return true;
      },
    });
    const [a, b] = await Promise.all([host, guest]);
    expect(seen.sort()).toEqual(['guest sees Father / Alex', 'host sees Alex / Father']);
    expect(a.myShares).toEqual([{ id: 'p1', name: 'Father' }]);
    expect(a.theirShares).toEqual([{ id: 'p9', name: 'Alex' }]);
    expect(b.theirShares).toEqual([{ id: 'p1', name: 'Father' }]);
  });

  it('passes on the internet sync server, if one is set', async () => {
    const { host, guest } = pairUp({ hostRelay: 'https://relay.example.org' });
    const [a, b] = await Promise.all([host, guest]);
    expect(b.peerRelay).toBe('https://relay.example.org');
    expect(a.peerRelay).toBe('');
  });

  it('refuses to pair when neither phone shares a profile', async () => {
    const { host, guest } = pairUp({ hostShare: [], guestShare: [] });
    await expect(host).rejects.toEqual(new PairError('nothing-shared'));
    await expect(guest).rejects.toBeInstanceOf(PairError);
  });

  it('never sends profile names before the code is proven', async () => {
    const lines: string[] = [];
    const [h, g] = wire();
    g.onLine((l) => lines.push(l));
    const host = runPairing({
      role: 'host',
      conn: h,
      me: { id: 'host-id', name: 'Host' },
      nonce: 'n1',
      crypto: fakeCrypto(),
      keys: { code: codeKey('123456') },
      share: [{ id: 'p1', name: 'Father' }],
      confirm: yes,
    });
    const base = { id: 'evil', name: 'Evil', nonce: 'x', pub: 'p' };
    const wrong: PairHello = {
      type: 'pair',
      ...base,
      proof: proofFor(hmac, codeKey('000000'), base),
    };
    g.send(JSON.stringify({ type: 'pairStart', method: 'code', commit: commitFor(hmac, wrong) }));
    await new Promise((r) => setTimeout(r, 0));
    g.send(JSON.stringify(wrong));
    await expect(host).rejects.toEqual(new PairError('wrong-code'));
    expect(lines.join(' ')).not.toContain('Father');
  });
});

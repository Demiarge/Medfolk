import { RelayError, type PacketHeader } from './relay';
import {
  fetchRelayInfo,
  httpLink,
  MAILBOX_HEADER,
  parseRelayAddress,
  relayKeys,
  type Sealer,
} from './relay-http';
import { hmac } from './testing';

describe('relay address', () => {
  it('cleans up https addresses', () => {
    expect(parseRelayAddress('  https://Relay.Example.org/  ', false)).toEqual({
      ok: true,
      address: 'https://relay.example.org',
    });
    expect(parseRelayAddress('https://example.org/medfolk', false)).toEqual({
      ok: true,
      address: 'https://example.org/medfolk',
    });
    expect(parseRelayAddress('', false)).toEqual({ ok: true, address: '' });
  });

  it('refuses plain http, except this computer in development', () => {
    expect(parseRelayAddress('http://relay.example.org', true)).toEqual({
      ok: false,
      reason: 'https',
    });
    expect(parseRelayAddress('http://localhost:8787', false)).toEqual({
      ok: false,
      reason: 'https',
    });
    expect(parseRelayAddress('http://localhost:8787', true)).toEqual({
      ok: true,
      address: 'http://localhost:8787',
    });
    expect(parseRelayAddress('ftp://relay.example.org', true)).toEqual({
      ok: false,
      reason: 'https',
    });
  });

  it('refuses things that are not addresses', () => {
    for (const bad of ['relay.example.org', 'https://', 'https://a b.org', 'https://user@x.org']) {
      expect(parseRelayAddress(bad, false)).toEqual({ ok: false, reason: 'format' });
    }
  });
});

describe('relay keys', () => {
  it('gives each direction its own mailbox and key, the same on both phones', () => {
    const a = relayKeys(hmac, 'secret', 'A', 'B');
    const b = relayKeys(hmac, 'secret', 'B', 'A');
    expect(a.outBox).toBe(b.inBox);
    expect(a.outKey).toBe(b.inKey);
    expect(a.inBox).toBe(b.outBox);
    expect(new Set([a.inBox, a.outBox, a.inKey, a.outKey]).size).toBe(4);
    expect(relayKeys(hmac, 'other', 'A', 'B').outBox).not.toBe(a.outBox);
  });
});

describe('relay HTTP link', () => {
  const keys = { inBox: 'in-box', outBox: 'out-box', inKey: 'in-key', outKey: 'out-key' };
  const header = { v: 1, schema: 3, from: 'A', n: 1, ack: 0, got: 0 } as PacketHeader;

  function setup(
    fetchImpl: (url: string, init: RequestInit) => Promise<Response>,
    sealer?: Partial<Sealer>,
  ) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchFn = ((url: string, init: RequestInit) => {
      calls.push({ url, init });
      return fetchImpl(url, init);
    }) as typeof fetch;
    const link = httpLink({
      base: 'https://relay.test',
      keys,
      fetch: fetchFn,
      bodyRef: (seq) => `file:///cache/${seq}.bin`,
      sealer: {
        upload: async () => ({ status: 201, body: '{"seq":42}' }),
        download: async () => ({ status: 200, header: JSON.stringify(header), bodyBytes: 0 }),
        ...sealer,
      },
    });
    return { link, calls };
  }

  it('lists a mailbox with its id in the header', async () => {
    const { link, calls } = setup(async () =>
      Response.json({ delivered: 3, packets: [{ seq: 4, at: 1, size: 9 }] }),
    );
    expect(await link.inbox()).toEqual({ delivered: 3, packets: [{ seq: 4, at: 1, size: 9 }] });
    expect(calls[0]?.url).toBe('https://relay.test/v1/packets');
    expect((calls[0]?.init.headers as Record<string, string>)[MAILBOX_HEADER]).toBe('in-box');
    await link.outbox();
    expect((calls[1]?.init.headers as Record<string, string>)[MAILBOX_HEADER]).toBe('out-box');
  });

  it('maps server answers to errors', async () => {
    const full = setup(async () => new Response('', { status: 507 }));
    await expect(full.link.remove(5)).rejects.toMatchObject({ kind: 'full' });
    const down = setup(async () => {
      throw new TypeError('Network request failed');
    });
    await expect(down.link.inbox()).rejects.toMatchObject({ kind: 'offline' });
    const tooBig = setup(async () => new Response(''), {
      upload: async () => ({ status: 413, body: '' }),
    });
    await expect(tooBig.link.upload(header)).rejects.toBeInstanceOf(RelayError);
  });

  it('uploads to the outbox and downloads from the inbox', async () => {
    const seen: string[] = [];
    const { link } = setup(async () => new Response(''), {
      upload: async (url, box, key) => {
        seen.push(`${url} ${box} ${key}`);
        return { status: 201, body: '{"seq":42}' };
      },
      download: async (url, box, key, bodyRef) => {
        seen.push(`${url} ${box} ${key} ${bodyRef}`);
        return { status: 200, header: JSON.stringify(header), bodyBytes: 10 };
      },
    });
    expect(await link.upload(header)).toBe(42);
    expect(await link.download(42)).toEqual({ header, body: 'file:///cache/42.bin' });
    expect(seen).toEqual([
      'https://relay.test/v1/packets out-box out-key',
      'https://relay.test/v1/packets/42 in-box in-key file:///cache/42.bin',
    ]);
  });

  it('treats a gone or unreadable packet as nothing', async () => {
    const gone = setup(async () => new Response(''), {
      download: async () => ({ status: 404, header: null, bodyBytes: 0 }),
    });
    expect(await gone.link.download(1)).toBeNull();
    const forged = setup(async () => new Response(''), {
      download: async () => ({ status: 200, header: null, bodyBytes: 0 }),
    });
    expect(await forged.link.download(1)).toBeNull();
  });

  it('checks that the address is a Medfolk relay', async () => {
    const fetchFn = (async () =>
      Response.json({
        service: 'medfolk-relay',
        api: 1,
        expiryDays: 10,
        maxPacketBytes: 7_900_000,
      })) as typeof fetch;
    expect(await fetchRelayInfo('https://relay.test', fetchFn)).toEqual({
      expiryDays: 10,
      maxPacketBytes: 7_900_000,
    });
    const other = (async () => new Response('<html>hello</html>')) as typeof fetch;
    await expect(fetchRelayInfo('https://example.org', other)).rejects.toMatchObject({
      kind: 'notRelay',
    });
  });
});

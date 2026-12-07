import type { Hmac } from './channel';
import {
  RelayError,
  type BoxList,
  type FileSlice,
  type PacketHeader,
  type RelayLink,
} from './relay';
import type { LineConnection } from './types';

// Deterministic stand-ins for HMAC-SHA256 and SHA-256 (the real ones are native).
export function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
export const hmac: Hmac = (key, message) => fnv(`${key}|${message}`);
export const sha = (data: string) => fnv(data);

/** Two linked line connections; delivery is async like a real socket. */
export function wire(): [LineConnection, LineConnection] {
  const make = () => {
    const lines = new Set<(l: string) => void>();
    const closes = new Set<() => void>();
    let closed = false;
    return { lines, closes, closed: () => closed, markClosed: () => (closed = true) };
  };
  const a = make();
  const b = make();
  const end = (self: typeof a, other: typeof a): LineConnection => ({
    send: (line) => {
      if (self.closed()) return;
      queueMicrotask(() => other.lines.forEach((l) => l(line)));
    },
    onLine: (l) => {
      self.lines.add(l);
      return () => self.lines.delete(l);
    },
    onClose: (l) => {
      self.closes.add(l);
      return () => self.closes.delete(l);
    },
    close: () => {
      for (const side of [self, other]) {
        if (side.closed()) continue;
        side.markClosed();
        queueMicrotask(() => side.closes.forEach((l) => l()));
      }
    },
  });
  return [end(a, b), end(b, a)];
}

type Stored = { at: number; header: string; body: string | null };

/** The relay server's mailbox rules in memory: seqs follow the clock, packets expire. */
export class FakeRelay {
  readonly boxes = new Map<
    string,
    { last: number; delivered: number; packets: Map<number, Stored> }
  >();
  down = false;
  /** Uploads and list calls, to check how chatty the protocol is. */
  calls = 0;

  constructor(
    private now: () => number,
    readonly expiryMs: number,
    readonly maxPacketBytes = 60_000,
  ) {}

  private box(id: string) {
    let box = this.boxes.get(id);
    if (!box) {
      box = { last: 0, delivered: 0, packets: new Map() };
      this.boxes.set(id, box);
    }
    for (const [seq, p] of box.packets) {
      if (p.at + this.expiryMs <= this.now()) box.packets.delete(seq);
    }
    return box;
  }

  private check() {
    this.calls++;
    if (this.down) throw new RelayError('offline');
  }

  put(id: string, packet: Omit<Stored, 'at'>): number {
    this.check();
    if (packet.header.length + (packet.body?.length ?? 0) > this.maxPacketBytes) {
      throw new RelayError('tooBig');
    }
    const box = this.box(id);
    const seq = Math.max(box.last + 1, this.now());
    box.last = seq;
    box.packets.set(seq, { ...packet, at: this.now() });
    return seq;
  }

  list(id: string): BoxList {
    this.check();
    const box = this.box(id);
    return {
      delivered: box.delivered,
      packets: [...box.packets].map(([seq, p]) => ({
        seq,
        at: p.at,
        size: p.header.length + (p.body?.length ?? 0),
      })),
    };
  }

  get(id: string, seq: number): Stored | null {
    this.check();
    return this.box(id).packets.get(seq) ?? null;
  }

  remove(id: string, upTo: number) {
    this.check();
    const box = this.box(id);
    for (const seq of box.packets.keys()) if (seq <= upTo) box.packets.delete(seq);
    box.delivered = Math.max(box.delivered, upTo);
  }

  /** What a phone's link calls its mailbox to another phone. */
  static boxId(from: string, to: string) {
    return `${from}>${to}`;
  }

  /** Puts an old packet back under a new seq, like a server replaying it. */
  replay(id: string, packet: Stored) {
    return this.put(id, { header: packet.header, body: packet.body });
  }

  /** Every packet ever seen in a mailbox, for replay tests. */
  snapshot(id: string): Stored[] {
    return [...this.box(id).packets.values()];
  }
}

/** A phone's view of the relay for one peer. `read` returns a file slice by ref. */
export function fakeLink(
  relay: FakeRelay,
  me: string,
  peer: string,
  read: (ref: string, offset: number, length: number) => string | null,
): RelayLink {
  const inBox = FakeRelay.boxId(peer, me);
  const outBox = FakeRelay.boxId(me, peer);
  return {
    inbox: async () => relay.list(inBox),
    outbox: async () => relay.list(outBox),
    async download(seq) {
      const p = relay.get(inBox, seq);
      return p ? { header: JSON.parse(p.header) as unknown, body: p.body } : null;
    },
    remove: async (upTo) => relay.remove(inBox, upTo),
    async upload(header: PacketHeader, file?: FileSlice) {
      const body = file ? read(file.ref, file.offset, file.length) : null;
      return relay.put(outBox, { header: JSON.stringify(header), body });
    },
  };
}

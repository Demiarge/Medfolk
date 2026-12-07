// A dumb mailbox per (sender, receiver) pair of phones. Packets are opaque encrypted bytes; the
// server never parses them. Knowing a mailbox id is the permission to use it.

export const MAILBOX_HEADER = 'medfolk-mailbox';
export const API_VERSION = 1;

export const DEFAULT_EXPIRY_DAYS = 10;
// Cloudflare's SQLite-backed Durable Objects cap a row at 8 MB (limits page, 2026-11); this
// leaves room for the other columns. The Node server uses the same number so both behave alike.
// It caps one upload, not the data: the app splits anything bigger into several packets.
export const MAX_PACKET_BYTES = 7_900_000;

const DAY_MS = 86_400_000;
// An empty mailbox's numbers outlive its packets this many expiry periods, so a sender that
// comes back late can still tell delivered packets from expired ones.
const KEEP_EMPTY_FACTOR = 3;
const MAILBOX_ID = /^[A-Za-z0-9_-]{32,128}$/;
const SEQ = /^\d{1,16}$/;

export interface RelayConfig {
  expiryDays: number;
  maxPacketBytes: number;
  now?: () => number;
}

/** EXPIRY_DAYS from the environment; decimals are allowed (handy for testing expiry). */
export function relayConfig(expiryDays: unknown): RelayConfig {
  const days = typeof expiryDays === 'string' && expiryDays.trim() ? Number(expiryDays) : NaN;
  return {
    expiryDays: Number.isFinite(days) && days > 0 ? days : DEFAULT_EXPIRY_DAYS,
    maxPacketBytes: MAX_PACKET_BYTES,
  };
}

export function isMailboxId(value: string | null | undefined): value is string {
  return typeof value === 'string' && MAILBOX_ID.test(value);
}

export interface BoxState {
  /** Highest seq handed out. Seqs follow the clock, so they never repeat even after a drop. */
  lastSeq: number;
  /** Highest seq the receiver deleted after processing it. */
  delivered: number;
  /** Last upload or delete. */
  touched: number;
}

export interface PacketInfo {
  seq: number;
  at: number;
  size: number;
}

export interface Store {
  transaction<T>(fn: () => T): T;
  box(box: string): BoxState | undefined;
  saveBox(box: string, state: BoxState): void;
  /** Removes the box and all its packets. */
  dropBox(box: string): void;
  boxes(): string[];
  addPacket(box: string, info: PacketInfo, data: Uint8Array): void;
  /** Oldest first. */
  packets(box: string): PacketInfo[];
  packet(box: string, seq: number): Uint8Array | undefined;
  deletePacketsUpTo(box: string, seq: number): void;
  deletePacketsAt(box: string, atOrBefore: number): void;
}

export interface MailboxList {
  delivered: number;
  packets: PacketInfo[];
}

export class Relay {
  readonly store: Store;
  readonly config: RelayConfig;

  constructor(store: Store, config: RelayConfig) {
    this.store = store;
    this.config = config;
  }

  private now(): number {
    return (this.config.now ?? Date.now)();
  }

  private get expiryMs(): number {
    return this.config.expiryDays * DAY_MS;
  }

  /** Deletes expired packets, and the box itself once it has been empty and idle long enough. */
  private expire(box: string, now: number): void {
    this.store.deletePacketsAt(box, now - this.expiryMs);
    const state = this.store.box(box);
    if (
      state &&
      state.touched <= now - this.expiryMs * KEEP_EMPTY_FACTOR &&
      this.store.packets(box).length === 0
    ) {
      this.store.dropBox(box);
    }
  }

  put(box: string, data: Uint8Array): number {
    return this.store.transaction(() => {
      const now = this.now();
      this.expire(box, now);
      const state = this.store.box(box) ?? { lastSeq: 0, delivered: 0, touched: now };
      const seq = Math.max(state.lastSeq + 1, now);
      this.store.addPacket(box, { seq, at: now, size: data.byteLength }, data);
      this.store.saveBox(box, { ...state, lastSeq: seq, touched: now });
      return seq;
    });
  }

  list(box: string): MailboxList {
    return this.store.transaction(() => {
      this.expire(box, this.now());
      return {
        delivered: this.store.box(box)?.delivered ?? 0,
        packets: this.store.packets(box),
      };
    });
  }

  get(box: string, seq: number): Uint8Array | undefined {
    return this.store.transaction(() => {
      this.expire(box, this.now());
      return this.store.packet(box, seq);
    });
  }

  /** The receiver processed everything up to `upTo`: delete it and remember the number. */
  ack(box: string, upTo: number): number {
    return this.store.transaction(() => {
      const now = this.now();
      this.expire(box, now);
      const state = this.store.box(box);
      if (!state) return 0;
      const seq = Math.min(upTo, state.lastSeq);
      if (seq <= state.delivered) return state.delivered;
      this.store.deletePacketsUpTo(box, seq);
      this.store.saveBox(box, { ...state, delivered: seq, touched: now });
      return seq;
    });
  }

  sweep(): void {
    const now = this.now();
    for (const box of this.store.boxes()) {
      this.store.transaction(() => this.expire(box, now));
    }
  }

  /** When the next sweep would delete something, or undefined if nothing is stored. */
  nextSweep(): number | undefined {
    let next: number | undefined;
    for (const box of this.store.boxes()) {
      const state = this.store.box(box);
      if (!state) continue;
      const oldest = this.store.packets(box)[0];
      const due = oldest
        ? oldest.at + this.expiryMs
        : state.touched + this.expiryMs * KEEP_EMPTY_FACTOR;
      if (next === undefined || due < next) next = due;
    }
    return next;
  }
}

export function isStorageFull(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /SQLITE_FULL|database or disk is full|exceeded.*storage|storage.*(limit|exceeded)/i.test(
    message,
  );
}

const JSON_HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store' };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function fail(status: number, error: string): Response {
  return json(status, { error });
}

/** Requests that need a mailbox (on Cloudflare: go to that mailbox's Durable Object). */
export function needsMailbox(request: Request): boolean {
  return new URL(request.url).pathname.startsWith('/v1/packets');
}

export function info(config: RelayConfig): Record<string, unknown> {
  return {
    service: 'medfolk-relay',
    api: API_VERSION,
    expiryDays: config.expiryDays,
    maxPacketBytes: config.maxPacketBytes,
  };
}

const TOO_LARGE = Symbol('too large');

async function readBody(request: Request, max: number): Promise<Uint8Array | typeof TOO_LARGE> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > max) return TOO_LARGE;
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return TOO_LARGE;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/**
 * The whole HTTP API:
 *   GET    /v1/info              service, api version, expiryDays, maxPacketBytes
 *   POST   /v1/packets           body = packet bytes             -> 201 { seq }
 *   GET    /v1/packets           -> { delivered, packets: [{ seq, at, size }] }
 *   GET    /v1/packets/<seq>     -> the bytes, or 404 when gone
 *   DELETE /v1/packets?upTo=<n>  receiver processed up to n      -> { delivered }
 * Every /v1/packets request carries the mailbox id in the `Medfolk-Mailbox` header (headers
 * stay out of access logs). Storage full answers 507; the sender keeps its data and retries.
 */
export async function handle(
  request: Request,
  relay: Relay | undefined,
  config: RelayConfig,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  try {
    if (path === '/' && request.method === 'GET') {
      return new Response('Medfolk relay\n', {
        headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' },
      });
    }
    if (path === '/v1/info') {
      return request.method === 'GET' ? json(200, info(config)) : fail(405, 'method_not_allowed');
    }
    const packetPath = /^\/v1\/packets(?:\/([^/]+))?$/.exec(path);
    if (!packetPath) return fail(404, 'not_found');
    if (!relay) return fail(500, 'no_mailbox');

    const box = request.headers.get(MAILBOX_HEADER);
    if (!isMailboxId(box)) return fail(400, 'bad_mailbox');
    const seqText = packetPath[1];

    if (seqText !== undefined) {
      if (request.method !== 'GET') return fail(405, 'method_not_allowed');
      if (!SEQ.test(seqText)) return fail(400, 'bad_seq');
      const data = relay.get(box, Number(seqText));
      if (!data) return fail(404, 'gone');
      return new Response(data, {
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': String(data.byteLength),
          'cache-control': 'no-store',
        },
      });
    }

    switch (request.method) {
      case 'POST': {
        const body = await readBody(request, config.maxPacketBytes);
        if (body === TOO_LARGE) return fail(413, 'too_large');
        if (body.byteLength === 0) return fail(400, 'empty');
        return json(201, { seq: relay.put(box, body) });
      }
      case 'GET':
        return json(200, relay.list(box));
      case 'DELETE': {
        const upTo = url.searchParams.get('upTo') ?? '';
        if (!SEQ.test(upTo)) return fail(400, 'bad_seq');
        return json(200, { delivered: relay.ack(box, Number(upTo)) });
      }
      default:
        return fail(405, 'method_not_allowed');
    }
  } catch (error) {
    if (isStorageFull(error)) return fail(507, 'storage_full');
    // Never log mailbox ids or bodies.
    console.error('medfolk-relay:', error instanceof Error ? error.message : error);
    return fail(500, 'server_error');
  }
}

import { isValidWireRow } from './merge';
import {
  backfillProfiles,
  delivered,
  isActive,
  isControlItem,
  outgoingControl,
  receiveControl,
  type ControlItem,
  type ShareEvent,
} from './sharing';
import { SYNC_SCHEMA_VERSION, type SyncStore, type WireRow } from './types';

// Sync through a relay server when the phones are never online together. Each direction
// of a pair has its own mailbox on the server; packets are sealed by the transport, so
// everything here only sees headers. One round with one peer:
//
//   receive  read our inbox in order, merge, then delete what was handled
//   settle   check our outbox: delivered, still waiting, or expired
//   send     control, backfill, changes since the last packet, files asked for, our ack
//
// Changes go as local_seq ranges (from, to]. The receiver moves its cursor only over a
// range that starts at or below it; a gap (an expired packet) asks for a resend.
// Every packet also says which of the other side's packet numbers arrived (`got`, and
// `gaps` below it), which settles control items, backfills and files exactly. The server's
// list only tells whether a packet the peer hasn't confirmed is still waiting. An expired
// packet is resent once; if a resent one expires too, only pings go until the peer
// answers, and then everything since its last ack.

export const PACKET_FORMAT = 1;

export type PacketHeader = {
  v: typeof PACKET_FORMAT;
  schema: number;
  from: string;
  /** Sender's packet number; anything not above the last one seen is a repeat or replay. */
  n: number;
  /** The sender has merged the recipient's changes up to this local_seq. */
  ack: number;
  /** Highest packet number of the recipient's that the sender has handled. */
  got: number;
  /** Ranges of the recipient's packet numbers below `got` that never arrived. */
  gaps?: [number, number][];
  /** The sender missed some changes: send them again from this local_seq. */
  resend?: number;
  changes?: { from: number; to: number; rows: WireRow[] };
  backfill?: WireRow[];
  control?: ControlItem[];
  /** File ids the sender is missing. */
  need?: string[];
  /** The packet's body is one chunk of this file. */
  file?: { id: string; index: number; total: number };
  /** Please answer, even with nothing new. */
  ping?: true;
};

export type BoxList = { delivered: number; packets: { seq: number; at: number; size: number }[] };

export type FileSlice = { ref: string; offset: number; length: number };

/** One peer's two mailboxes on one server. `body` refs are whatever the store understands. */
export interface RelayLink {
  /** The peer's mailbox to this phone. */
  inbox(): Promise<BoxList>;
  /** This phone's mailbox to the peer. */
  outbox(): Promise<BoxList>;
  /** null when the packet is gone or can't be opened. */
  download(seq: number): Promise<{ header: unknown; body: string | null } | null>;
  /** Deletes inbox packets up to seq. */
  remove(upTo: number): Promise<void>;
  /** Uploads to the outbox; resolves with the server's seq. */
  upload(header: PacketHeader, file?: FileSlice): Promise<number>;
}

/** notRelay: the address answers, but isn't a Medfolk relay. */
export type RelayErrorKind = 'offline' | 'full' | 'server' | 'tooBig' | 'notRelay';

export class RelayError extends Error {
  constructor(
    readonly kind: RelayErrorKind,
    detail = '',
  ) {
    super(`Relay ${kind}${detail ? `: ${detail}` : ''}`);
  }
}

export type OutRecord = {
  seq: number;
  n: number;
  at: number;
  /** Uploaded after an earlier packet expired; if this expires too, the peer is silent. */
  resent: boolean;
  /** The header asked for an answer. */
  asks: boolean;
  /** Nothing but "are you there?". */
  ping?: boolean;
  control?: ControlItem[];
  backfill?: { build: number; profiles: string[] };
  file?: string;
};

export type RelayPeerState = {
  outN: number;
  inN: number;
  /** Packet numbers of the peer's that never arrived (it reads these as lost). */
  gaps: [number, number][];
  /** What the peer last said about our packets. */
  theirGot: number;
  theirGaps: [number, number][];
  /** Our local_seq already put into packets. */
  queuedSeq: number;
  heardAt: number | null;
  resent: boolean;
  silent: boolean;
  /** The peer's sync schema when it differs from ours. */
  theirSchema: number | null;
  /** Inbox packets up to here were unreadable with this schema; skipped while it lasts. */
  skipUpTo: number;
  skipSchema: number;
  /** Our cursor when we last asked for a resend (asked once per gap). */
  resendAsked: number | null;
  needKey: string;
  needAt: number | null;
  controlKey: string;
  /** Files the peer asked for that haven't gone yet. */
  wanted: string[];
  outbox: OutRecord[];
};

export interface RelayStore extends SyncStore {
  sentSeq(peerId: string): number;
  relayState(peerId: string): RelayPeerState | null;
  saveRelayState(peerId: string, state: RelayPeerState): void;
  /** A file of a profile shared with this peer: where it is and its size. */
  fileSource(peerId: string, id: string): { ref: string; size: number } | null;
  /** Keeps a received chunk; with the last one in, joins the file and checks its hash. */
  saveFileChunk(
    id: string,
    index: number,
    total: number,
    body: string,
  ): Promise<'partial' | 'done' | 'bad'>;
}

export type Limits = { expiryMs: number; maxPacketBytes: number };

export type RoundResult = {
  peerId: string;
  received: number;
  ignored: number;
  photosReceived: number;
  events: ShareEvent[];
  sharesChanged: boolean;
  /** A readable packet came from the peer. */
  heard: boolean;
  uploaded: number;
  /** The peer's packets use another sync schema. */
  mismatch: boolean;
  silent: boolean;
  error: RelayErrorKind | null;
};

const BATCH = 200;
// Room for the header fields around the rows (ids, control items, need lists).
const HEADER_ROOM = 16 * 1024;
const MAX_ROWS_CHARS = 2_000_000;
const MAX_CHUNK_BYTES = 4 * 1024 * 1024;
const MAX_NEED = 200;
const MAX_WANTED = 500;
const MAX_GAPS = 20;
const SAFE_ID = /^[A-Za-z0-9_.-]{1,128}$/;

export function initialRelayState(sentSeq: number): RelayPeerState {
  return {
    outN: 0,
    inN: 0,
    gaps: [],
    theirGot: 0,
    theirGaps: [],
    queuedSeq: sentSeq,
    heardAt: null,
    resent: false,
    silent: false,
    theirSchema: null,
    skipUpTo: 0,
    skipSchema: 0,
    resendAsked: null,
    needKey: '',
    needAt: null,
    controlKey: '',
    wanted: [],
    outbox: [],
  };
}

/** After a restore every cursor starts over; in-flight bookkeeping is dropped too. */
export function afterRestore(state: RelayPeerState): RelayPeerState {
  return { ...state, queuedSeq: 0, outbox: [], controlKey: '', needKey: '', resendAsked: null };
}

/** Uncompressed JSON per packet: UTF-8 can take 3 bytes a char, compression only shrinks. */
export function rowsBudget(limits: Limits): number {
  return Math.max(
    1024,
    Math.min(MAX_ROWS_CHARS, Math.floor((limits.maxPacketBytes - HEADER_ROOM) / 3)),
  );
}

export function chunkBytes(limits: Limits): number {
  return Math.max(1024, Math.min(MAX_CHUNK_BYTES, limits.maxPacketBytes - HEADER_ROOM));
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isSafeId = (v: unknown): v is string => typeof v === 'string' && SAFE_ID.test(v);

/** Checks a header from the network; null if it isn't one of ours. */
export function parseHeader(raw: unknown): PacketHeader | null {
  if (!raw || typeof raw !== 'object') return null;
  const h = raw as Record<string, unknown>;
  if (h.v !== PACKET_FORMAT || !isNum(h.schema) || typeof h.from !== 'string') return null;
  if (!isNum(h.n) || !isNum(h.ack) || !isNum(h.got)) return null;
  if (h.resend !== undefined && !isNum(h.resend)) return null;
  const out: PacketHeader = {
    v: PACKET_FORMAT,
    schema: h.schema,
    from: h.from,
    n: h.n,
    ack: h.ack,
    got: h.got,
  };
  if (h.gaps !== undefined) {
    if (!Array.isArray(h.gaps)) return null;
    out.gaps = h.gaps
      .filter((g): g is [number, number] => Array.isArray(g) && isNum(g[0]) && isNum(g[1]))
      .slice(-MAX_GAPS);
  }
  if (h.resend !== undefined) out.resend = h.resend as number;
  if (h.changes !== undefined) {
    const c = h.changes as Record<string, unknown> | null;
    if (!c || !isNum(c.from) || !isNum(c.to) || !Array.isArray(c.rows)) return null;
    out.changes = { from: c.from, to: c.to, rows: c.rows.filter(isValidWireRow) };
  }
  if (h.backfill !== undefined) {
    if (!Array.isArray(h.backfill)) return null;
    out.backfill = h.backfill.filter(isValidWireRow);
  }
  if (h.control !== undefined) {
    if (!Array.isArray(h.control)) return null;
    out.control = h.control.filter(isControlItem);
  }
  if (h.need !== undefined) {
    if (!Array.isArray(h.need)) return null;
    out.need = h.need.filter(isSafeId).slice(0, MAX_NEED);
  }
  if (h.file !== undefined) {
    const f = h.file as Record<string, unknown> | null;
    if (!f || !isSafeId(f.id) || !isNum(f.index) || !isNum(f.total)) return null;
    if (f.index < 0 || f.total < 1 || f.index >= f.total) return null;
    out.file = { id: f.id, index: f.index, total: f.total };
  }
  if (h.ping === true) out.ping = true;
  return out;
}

type Extra = Omit<PacketHeader, 'v' | 'schema' | 'from' | 'n' | 'ack' | 'got' | 'gaps'>;

const inGaps = (n: number, gaps: readonly [number, number][]) =>
  gaps.some(([from, to]) => n >= from && n <= to);
type RecordFields = Omit<OutRecord, 'seq' | 'n' | 'at' | 'resent' | 'asks'>;

/** One exchange with one peer through its two mailboxes. Never throws for network trouble. */
export async function relayRound(
  store: RelayStore,
  link: RelayLink,
  peerId: string,
  limits: Limits,
  now: () => number = Date.now,
): Promise<RoundResult> {
  const result: RoundResult = {
    peerId,
    received: 0,
    ignored: 0,
    photosReceived: 0,
    events: [],
    sharesChanged: false,
    heard: false,
    uploaded: 0,
    mismatch: false,
    silent: false,
    error: null,
  };
  const state = store.relayState(peerId) ?? initialRelayState(store.sentSeq(peerId));
  const save = () => store.saveRelayState(peerId, state);
  state.queuedSeq = Math.max(state.queuedSeq, store.sentSeq(peerId));
  let wake = false;
  // This app was updated to the schema the peer had.
  if (state.theirSchema === SYNC_SCHEMA_VERSION) {
    state.theirSchema = null;
    wake = true;
  }

  try {
    const inbound = await receive();
    const waiting = await settle();
    await send(inbound, waiting);
  } catch (error) {
    if (!(error instanceof RelayError)) throw error;
    result.error = error.kind;
  } finally {
    save();
  }
  result.mismatch = state.theirSchema != null;
  result.silent = state.silent;
  return result;

  /** Spends the packet number first: a lost reply must never make us reuse it. */
  async function put(extra: Extra, fields: RecordFields = {}, file?: FileSlice) {
    const n = ++state.outN;
    save();
    // Asks for an answer when we haven't heard in a while, or the packet needs confirming.
    const asks =
      state.heardAt == null ||
      now() - state.heardAt > limits.expiryMs ||
      !!(extra.ping || extra.control || extra.backfill);
    const header: PacketHeader = {
      v: PACKET_FORMAT,
      schema: SYNC_SCHEMA_VERSION,
      from: store.deviceId,
      n,
      ack: store.receivedSeq(peerId),
      got: state.inN,
      ...(state.gaps.length ? { gaps: state.gaps } : {}),
      ...extra,
      ...(asks ? { ping: true as const } : {}),
    };
    const seq = await link.upload(header, file);
    state.outbox.push({ seq, n, at: now(), resent: state.resent, asks, ...fields });
    result.uploaded++;
    save();
  }

  async function receive() {
    const list = await link.inbox();
    let handled = 0;
    let maxTo = 0;
    let answer = false;
    try {
      for (const p of [...list.packets].sort((a, b) => a.seq - b.seq)) {
        if (state.skipSchema === SYNC_SCHEMA_VERSION && p.seq <= state.skipUpTo) continue;
        const got = await link.download(p.seq);
        const raw = got?.header as { schema?: unknown; from?: unknown } | undefined;
        if (raw && raw.from === peerId && isNum(raw.schema) && raw.schema !== SYNC_SCHEMA_VERSION) {
          // Left in the mailbox: readable once both phones run the same version.
          state.theirSchema = raw.schema;
          state.skipUpTo = p.seq;
          state.skipSchema = SYNC_SCHEMA_VERSION;
          continue;
        }
        const h = got ? parseHeader(got.header) : null;
        if (!h || h.from !== peerId || h.n <= state.inN) {
          handled = p.seq; // gone, unreadable or a repeat
          continue;
        }
        if (h.n > state.inN + 1) {
          state.gaps = [...state.gaps, [state.inN + 1, h.n - 1] as [number, number]].slice(
            -MAX_GAPS,
          );
        }
        state.inN = h.n;
        state.theirGot = Math.max(state.theirGot, h.got);
        state.theirGaps = h.gaps ?? [];
        result.heard = true;
        state.heardAt = now();
        if (state.silent || state.theirSchema != null) wake = true;
        state.silent = false;
        state.theirSchema = null;
        // The peer is reading again: an expiry from here on is a first one.
        state.resent = false;
        for (const r of state.outbox) r.resent = false;
        if (h.ping) answer = true;
        await handle(h, got?.body ?? null);
        maxTo = Math.max(maxTo, h.changes?.to ?? 0);
        handled = p.seq;
        save();
      }
    } finally {
      if (handled > 0) await link.remove(handled);
    }
    return { maxTo, answer };
  }

  async function handle(h: PacketHeader, body: string | null) {
    // Control first, so rows of a share accepted in this packet are let in.
    for (const item of h.control ?? []) {
      const change = receiveControl(store.shares(peerId), peerId, item, now());
      if (change.upsert.length || change.remove.length) result.sharesChanged = true;
      store.saveShares(change);
      result.events.push(...change.events);
    }
    if (h.backfill?.length) merge(h.backfill);
    if (h.changes) {
      merge(h.changes.rows);
      const cursor = store.receivedSeq(peerId);
      if (h.changes.from <= cursor && h.changes.to > cursor) {
        store.setReceivedSeq(peerId, h.changes.to);
      }
    }
    // Not a max: after a restore the peer's cursor really is lower.
    store.setSentSeq(peerId, h.ack);
    state.queuedSeq = Math.max(state.queuedSeq, h.ack);
    if (h.resend !== undefined && h.resend < state.queuedSeq) {
      state.queuedSeq = Math.max(0, h.resend);
    }
    if (h.need?.length) {
      state.wanted = [...new Set([...state.wanted, ...h.need])].slice(0, MAX_WANTED);
    }
    if (h.file && body != null) {
      const outcome = await store.saveFileChunk(h.file.id, h.file.index, h.file.total, body);
      if (outcome === 'done') result.photosReceived++;
    }
  }

  function merge(rows: WireRow[]) {
    const { applied, ignored } = store.apply(peerId, rows);
    result.received += applied;
    result.ignored += ignored;
  }

  /** Sorts our packets into confirmed, lost and still out there. Returns the waiting seqs. */
  async function settle(): Promise<ReadonlySet<number>> {
    if (!state.outbox.length) return new Set();
    const unconfirmed = state.outbox.some((r) => r.n > state.theirGot);
    const out = unconfirmed ? await link.outbox() : null;
    const waiting = new Set(out?.packets.map((p) => p.seq) ?? []);
    const kept: OutRecord[] = [];
    const doneControl: ControlItem[] = [];
    const failed = new Set<number>();
    const builds = new Map<number, string[]>();
    let expired = false;
    let expiredResend = false;
    const lost = (r: OutRecord) => {
      if (r.backfill) failed.add(r.backfill.build);
      if (r.control) state.controlKey = '';
    };
    for (const r of state.outbox) {
      if (r.backfill) builds.set(r.backfill.build, r.backfill.profiles);
      if (r.n <= state.theirGot) {
        if (inGaps(r.n, state.theirGaps)) lost(r);
        else if (r.control) doneControl.push(...r.control);
      } else if (out && (waiting.has(r.seq) || r.seq <= out.delivered)) {
        // Waiting, or taken and not confirmed yet.
        kept.push(r);
      } else {
        lost(r);
        if (!r.ping) {
          expired = true;
          if (r.resent) expiredResend = true;
        }
      }
    }
    // A build that lost a packet is sent again whole; its other packets no longer count.
    for (const r of kept) if (r.backfill && failed.has(r.backfill.build)) delete r.backfill;
    state.outbox = kept;
    if (doneControl.length) store.saveShares(delivered(store.shares(peerId), doneControl));
    const pending = new Set(kept.flatMap((r) => (r.backfill ? [r.backfill.build] : [])));
    markBackfilled(
      new Set(
        [...builds]
          .filter(([build]) => !failed.has(build) && !pending.has(build))
          .flatMap(([, profiles]) => profiles),
      ),
    );
    if (expiredResend) {
      state.silent = true;
    } else if (expired && !state.resent) {
      state.resent = true;
      state.queuedSeq = Math.min(state.queuedSeq, store.sentSeq(peerId));
    }
    return waiting;
  }

  function markBackfilled(profiles: ReadonlySet<string>) {
    const rows = store.shares(peerId).filter((r) => profiles.has(r.profileId) && isActive(r));
    if (rows.length) {
      store.saveShares({
        upsert: rows.map((r) => ({ ...r, backfillDone: true })),
        remove: [],
        events: [],
      });
    }
  }

  async function send(inbound: { maxTo: number; answer: boolean }, waiting: ReadonlySet<number>) {
    const cursor = store.receivedSeq(peerId);
    if (state.resendAsked != null && cursor > state.resendAsked) state.resendAsked = null;
    const askResend = inbound.maxTo > cursor && state.resendAsked !== cursor;

    if (state.theirSchema != null || state.silent) {
      // Only "are you there?", and only while nothing of ours is waiting.
      if (!state.outbox.some((r) => waiting.has(r.seq))) await put({ ping: true }, { ping: true });
      return;
    }
    if (wake) {
      state.queuedSeq = Math.min(state.queuedSeq, store.sentSeq(peerId));
      state.controlKey = '';
      state.needKey = '';
    }

    // These ride on the last changes packet.
    const extra: Extra = {};
    const fields: RecordFields = {};
    const control = outgoingControl(store.shares(peerId));
    const controlKey = JSON.stringify(control);
    if (control.length && controlKey !== state.controlKey) {
      extra.control = control;
      fields.control = control;
    } else {
      state.controlKey = controlKey;
    }
    if (askResend) extra.resend = cursor;
    const missing = store.missingPhotos(peerId).filter(isSafeId).slice(0, MAX_NEED);
    const needKey = missing.join(',');
    if (
      missing.length > 0 &&
      (needKey !== state.needKey || state.needAt == null || now() - state.needAt > limits.expiryMs)
    ) {
      extra.need = missing;
    }

    await sendBackfill();

    const budget = rowsBudget(limits);
    let from = state.queuedSeq;
    let to = from;
    let rows: WireRow[] = [];
    let size = 0;
    let limit = BATCH;
    const flush = async (last: boolean) => {
      const carry = last && Object.keys(extra).length > 0;
      await put({ changes: { from, to, rows }, ...(carry ? extra : {}) }, carry ? fields : {});
      if (carry) {
        if (extra.control) state.controlKey = controlKey;
        if (extra.resend !== undefined) state.resendAsked = extra.resend;
        if (extra.need) {
          state.needKey = needKey;
          state.needAt = now();
        }
      }
      state.queuedSeq = to;
      from = to;
      rows = [];
      size = 0;
    };
    for (;;) {
      const batch = store.changesSince(peerId, to, limit);
      const batchSize = JSON.stringify(batch.rows).length;
      if (batchSize > budget && limit > 1) {
        limit = Math.max(1, Math.floor(limit / 2));
        continue;
      }
      if (rows.length && size + batchSize > budget) await flush(false);
      rows.push(...batch.rows);
      size += batchSize;
      to = Math.max(to, batch.lastSeq);
      limit = BATCH;
      if (!batch.more) break;
    }
    // A range whose rows were all filtered out only goes along with something else.
    if (rows.length || Object.keys(extra).length > 0 || inbound.answer) await flush(true);

    await sendFiles();

    const stale = state.heardAt == null || now() - state.heardAt > limits.expiryMs;
    if (result.uploaded === 0 && stale && !state.outbox.some((r) => r.asks && waiting.has(r.seq))) {
      await put({ ping: true }, { ping: true });
    }
  }

  async function sendBackfill() {
    const inFlight = new Set(state.outbox.flatMap((r) => r.backfill?.profiles ?? []));
    const profiles = [...backfillProfiles(store.shares(peerId))].filter((p) => !inFlight.has(p));
    if (!profiles.length) return;
    const set = new Set(profiles);
    const build = state.outN + 1;
    const budget = rowsBudget(limits);
    let cursor = 0;
    let rows: WireRow[] = [];
    let size = 0;
    let limit = BATCH;
    let sent = 0;
    const flush = async () => {
      await put({ backfill: rows }, { backfill: { build, profiles } });
      sent++;
      rows = [];
      size = 0;
    };
    for (;;) {
      const batch = store.backfillRows(peerId, set, cursor, state.queuedSeq, limit);
      const batchSize = JSON.stringify(batch.rows).length;
      if (batchSize > budget && limit > 1) {
        limit = Math.max(1, Math.floor(limit / 2));
        continue;
      }
      if (rows.length && size + batchSize > budget) await flush();
      rows.push(...batch.rows);
      size += batchSize;
      cursor = batch.lastSeq;
      limit = BATCH;
      if (!batch.more) break;
    }
    if (rows.length) await flush();
    if (sent === 0) markBackfilled(set);
  }

  async function sendFiles() {
    const inFlight = new Set(state.outbox.flatMap((r) => (r.file ? [r.file] : [])));
    const chunk = chunkBytes(limits);
    for (const id of [...state.wanted]) {
      if (inFlight.has(id)) continue;
      const source = store.fileSource(peerId, id);
      if (source) {
        const total = Math.max(1, Math.ceil(source.size / chunk));
        for (let index = 0; index < total; index++) {
          const offset = index * chunk;
          await put(
            { file: { id, index, total } },
            { file: id },
            { ref: source.ref, offset, length: Math.min(chunk, source.size - offset) },
          );
        }
      }
      state.wanted = state.wanted.filter((w) => w !== id);
      save();
    }
  }
}

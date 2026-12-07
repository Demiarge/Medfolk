import type { Hmac } from './channel';
import type { LineConnection } from './types';

// Pairing, before there's a shared secret. Both sides prove they know the key
// (the QR token, or the 6-digit code) over their ECDH public keys, so the final
// secret can't be read off the wire. The guest commits to its proof before it
// sees the host's, so neither side can brute-force the short code offline and
// answer in the same attempt.
//
//   guest -> host   pairStart { method, commit }
//   host  -> guest  pair      { id, name, nonce, pub, proof }
//   guest -> host   pair      { ... }            (must match the commit)
//   both            pairShares { profiles, relay? }  (once the other side is verified)
//   both            pairAccept | pairReject      (after each person taps Allow)

export type PairMethod = 'qr' | 'code';

export type PairHello = {
  type: 'pair';
  id: string;
  name: string;
  nonce: string;
  pub: string;
  proof: string;
};

type PairStart = { type: 'pairStart'; method: PairMethod; commit: string };

export type QrPayload = {
  v: 1;
  id: string;
  name: string;
  host: string;
  port: number;
  token: string;
};

export type PairCrypto = {
  hmac: Hmac;
  keyPair(): { id: number; publicKey: string };
  shared(keyPairId: number, peerPublicKey: string): string;
  forget(keyPairId: number): void;
};

export type PairErrorReason =
  'wrong-code' | 'declined' | 'closed' | 'protocol' | 'timeout' | 'nothing-shared';

/** A profile one phone shares at pairing: its id and the name it goes by there. */
export type SharedProfile = { id: string; name: string };

const MAX_SHARED = 50;

function isSharedList(value: unknown): value is SharedProfile[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_SHARED &&
    value.every(
      (p) =>
        p &&
        typeof (p as SharedProfile).id === 'string' &&
        typeof (p as SharedProfile).name === 'string',
    )
  );
}

export class PairError extends Error {
  constructor(readonly reason: PairErrorReason) {
    super(`Pairing failed: ${reason}`);
  }
}

export function toHex(text: string): string {
  let out = '';
  for (const byte of new TextEncoder().encode(text)) out += byte.toString(16).padStart(2, '0');
  return out;
}

export function codeKey(code: string): string {
  return toHex(`medfolk-code:${code.replace(/\D/g, '')}`);
}

const COMMIT_KEY = toHex('medfolk-commit');

function helloBody(h: Omit<PairHello, 'type' | 'proof'>): string {
  return `pair|${h.id}|${h.name}|${h.nonce}|${h.pub}`;
}

export function proofFor(hmac: Hmac, keyHex: string, h: Omit<PairHello, 'type' | 'proof'>) {
  return hmac(keyHex, helloBody(h));
}

export function commitFor(hmac: Hmac, hello: PairHello): string {
  return hmac(COMMIT_KEY, `${helloBody(hello)}|${hello.proof}`);
}

export function deriveSecret(
  hmac: Hmac,
  sharedHex: string,
  keyHex: string,
  nonceA: string,
  nonceB: string,
): string {
  const [a, b] = [nonceA, nonceB].sort();
  return hmac(sharedHex, `secret|${keyHex}|${a}|${b}`);
}

export function parseQr(text: string): QrPayload | null {
  try {
    const v = JSON.parse(text) as Partial<QrPayload>;
    if (
      v.v === 1 &&
      typeof v.id === 'string' &&
      typeof v.name === 'string' &&
      typeof v.host === 'string' &&
      typeof v.port === 'number' &&
      typeof v.token === 'string' &&
      /^[0-9a-f]{32,}$/.test(v.token)
    ) {
      return v as QrPayload;
    }
  } catch {
    // not one of ours
  }
  return null;
}

export function isPairHello(value: unknown): value is PairHello {
  const v = value as Partial<PairHello> | null;
  return (
    v?.type === 'pair' &&
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    typeof v.nonce === 'string' &&
    typeof v.pub === 'string' &&
    typeof v.proof === 'string'
  );
}

function isPairStart(value: unknown): value is PairStart {
  const v = value as Partial<PairStart> | null;
  return (
    v?.type === 'pairStart' &&
    (v.method === 'qr' || v.method === 'code') &&
    typeof v.commit === 'string'
  );
}

export type PairOutcome = {
  peerId: string;
  peerName: string;
  secret: string;
  /** Profiles this phone shares with the peer, and the ones the peer shares here. */
  myShares: SharedProfile[];
  theirShares: SharedProfile[];
  /** The peer's internet sync server, '' if none. */
  peerRelay: string;
};

const PAIR_TIMEOUT_MS = 90_000;

type Common = {
  conn: LineConnection;
  me: { id: string; name: string };
  nonce: string;
  crypto: PairCrypto;
  /** Profiles this phone shares; at least one phone must share something. */
  share: SharedProfile[];
  /** This phone's internet sync server, if any; passed on like the profile list. */
  relay?: string;
  /** Shows "Allow <name> to sync with this phone?" with both lists; true for Allow. */
  confirm: (
    peerName: string,
    theirShares: SharedProfile[],
    myShares: SharedProfile[],
  ) => Promise<boolean>;
};

export type HostOptions = Common & { role: 'host'; keys: Partial<Record<PairMethod, string>> };
export type GuestOptions = Common & { role: 'guest'; method: PairMethod; key: string };

export function runPairing(options: HostOptions | GuestOptions): Promise<PairOutcome> {
  const { conn, me, nonce, crypto } = options;
  const { hmac } = crypto;

  return new Promise((resolve, reject) => {
    const pair = crypto.keyPair();
    let keyPairUsed = false;
    let key: string | null = options.role === 'guest' ? options.key : null;
    let commit: string | null = null;
    let myHello: PairHello | null = null;
    let peer: PairHello | null = null;
    let mine: boolean | null = null;
    let theirs: boolean | null = null;
    let theirShares: SharedProfile[] | null = null;
    let theirRelay = '';
    let asked = false;
    let done = false;

    const finish = (result: PairOutcome | PairError) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      unsubscribeLine();
      unsubscribeClose();
      if (!keyPairUsed) crypto.forget(pair.id);
      conn.close();
      if (result instanceof PairError) reject(result);
      else resolve(result);
    };
    const fail = (reason: PairErrorReason) => finish(new PairError(reason));
    const timer = setTimeout(() => fail('timeout'), PAIR_TIMEOUT_MS);

    const makeHello = (k: string): PairHello => {
      const base = { id: me.id, name: me.name, nonce, pub: pair.publicKey };
      return { type: 'pair', ...base, proof: proofFor(hmac, k, base) };
    };

    const settle = () => {
      if (done || mine == null || theirs == null || !peer || !key) return;
      if (!mine || !theirs) return fail('declined');
      keyPairUsed = true;
      let shared: string;
      try {
        shared = crypto.shared(pair.id, peer.pub);
      } catch {
        return fail('protocol');
      }
      finish({
        peerId: peer.id,
        peerName: peer.name,
        secret: deriveSecret(hmac, shared, key, nonce, peer.nonce),
        myShares: options.share,
        theirShares: theirShares ?? [],
        peerRelay: theirRelay,
      });
    };

    // Asks once the peer is verified and its list has arrived.
    const ask = async () => {
      if (asked || !peer || theirShares == null) return;
      asked = true;
      if (theirShares.length + options.share.length === 0) return fail('nothing-shared');
      const allowed = await options.confirm(peer.name, theirShares, options.share);
      if (done) return;
      mine = allowed;
      conn.send(JSON.stringify({ type: allowed ? 'pairAccept' : 'pairReject' }));
      settle();
    };

    // Profile names go only to a phone that has proven it knows the code.
    const sendShares = () =>
      conn.send(
        JSON.stringify({
          type: 'pairShares',
          profiles: options.share,
          ...(options.relay ? { relay: options.relay } : {}),
        }),
      );

    const verified = (msg: PairHello, k: string) =>
      msg.id !== me.id && proofFor(hmac, k, msg) === msg.proof;

    const handle = (line: string) => {
      if (done) return;
      let msg: unknown;
      try {
        msg = JSON.parse(line);
      } catch {
        return fail('protocol');
      }

      if (options.role === 'host') {
        if (isPairStart(msg)) {
          if (commit) return fail('protocol');
          const k = options.keys[msg.method];
          if (!k) return fail('wrong-code');
          key = k;
          commit = msg.commit;
          myHello = makeHello(k);
          conn.send(JSON.stringify(myHello));
          return;
        }
        if (isPairHello(msg)) {
          if (!commit || !key || peer) return fail('protocol');
          if (commitFor(hmac, msg) !== commit || !verified(msg, key)) return fail('wrong-code');
          peer = msg;
          sendShares();
          void ask();
          return;
        }
      } else if (isPairHello(msg)) {
        if (peer || !myHello) return fail('protocol');
        if (!verified(msg, key!)) return fail('wrong-code');
        peer = msg;
        conn.send(JSON.stringify(myHello));
        sendShares();
        void ask();
        return;
      }

      if ((msg as { type?: unknown } | null)?.type === 'pairShares') {
        const profiles = (msg as { profiles?: unknown }).profiles;
        if (!peer || theirShares != null || !isSharedList(profiles)) return fail('protocol');
        theirShares = profiles;
        const relay = (msg as { relay?: unknown }).relay;
        if (typeof relay === 'string' && relay.length <= 300) theirRelay = relay;
        void ask();
        return;
      }

      const type = (msg as { type?: unknown } | null)?.type;
      if (type === 'pairAccept' || type === 'pairReject') {
        if (!peer) return fail('protocol');
        theirs = type === 'pairAccept';
        settle();
      }
    };

    const unsubscribeClose = conn.onClose(() => fail(peer ? 'closed' : 'wrong-code'));
    const unsubscribeLine = conn.onLine(handle);

    if (options.role === 'guest') {
      myHello = makeHello(options.key);
      conn.send(
        JSON.stringify({
          type: 'pairStart',
          method: options.method,
          commit: commitFor(hmac, myHello),
        } satisfies PairStart),
      );
    }
  });
}

/** True when a connection's first line starts pairing rather than sync. */
export function isPairingLine(line: string): boolean {
  try {
    return isPairStart(JSON.parse(line));
  } catch {
    return false;
  }
}

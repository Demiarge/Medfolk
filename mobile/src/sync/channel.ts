import type { Channel, LineConnection, Message } from './types';

export type Hmac = (keyHex: string, message: string) => string;

type Envelope = { from: string; n: number; body: Message; mac: string };

function signed(from: string, n: number, body: Message): string {
  return `${from}|${n}|${JSON.stringify(body)}`;
}

/**
 * Signs every outgoing message with the pair's shared secret and drops the
 * connection on anything unknown, unsigned, misattributed or replayed.
 * The connecting side knows its peer up front; the listening side learns it
 * from the first valid message.
 */
export function secureChannel(
  conn: LineConnection,
  options: {
    me: string;
    peerId?: string;
    secretFor: (peerId: string) => string | null;
    hmac: Hmac;
    onPeer?: (peerId: string) => void;
  },
): Channel & { peerId(): string | null } {
  let peer = options.peerId ?? null;
  let outN = 0;
  let inN = -1;
  const listeners = new Set<(m: Message) => void>();
  // Messages that arrive before anyone listens (the first one identifies the peer).
  const backlog: Message[] = [];

  const reject = () => conn.close();

  conn.onLine((line) => {
    let env: Envelope;
    try {
      env = JSON.parse(line) as Envelope;
    } catch {
      reject();
      return;
    }
    if (typeof env?.from !== 'string' || typeof env.n !== 'number' || typeof env.mac !== 'string') {
      reject();
      return;
    }
    if (peer && env.from !== peer) return reject();
    const secret = options.secretFor(env.from);
    if (!secret) return reject();
    if (options.hmac(secret, signed(env.from, env.n, env.body)) !== env.mac) return reject();
    if (env.n <= inN) return reject();
    inN = env.n;
    if (!peer) {
      peer = env.from;
      options.onPeer?.(peer);
    }
    if (listeners.size === 0) backlog.push(env.body);
    else for (const l of [...listeners]) l(env.body);
  });

  return {
    peerId: () => peer,
    send(body) {
      if (!peer) throw new Error('Peer unknown; wait for its first message');
      const secret = options.secretFor(peer);
      if (!secret) throw new Error('No secret for peer');
      const n = outN++;
      const mac = options.hmac(secret, signed(options.me, n, body));
      conn.send(JSON.stringify({ from: options.me, n, body, mac }));
    },
    onMessage(listener) {
      listeners.add(listener);
      const queued = backlog.splice(0);
      if (queued.length) queueMicrotask(() => queued.forEach((m) => listener(m)));
      return () => listeners.delete(listener);
    },
    onClose: (listener) => conn.onClose(listener),
    close: () => conn.close(),
  };
}

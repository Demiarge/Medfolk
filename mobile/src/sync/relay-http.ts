import type { Hmac } from './channel';
import { RelayError, type BoxList, type FileSlice, type RelayLink } from './relay';

// The relay's HTTP API. JSON calls use fetch; packets go through a Sealer, which encrypts
// and moves the bytes natively in the app (node:crypto in the PC test peer).

export const MAILBOX_HEADER = 'medfolk-mailbox';
const TIMEOUT_MS = 20_000;

export type Sealer = {
  upload(
    url: string,
    mailbox: string,
    keyHex: string,
    header: string,
    file: FileSlice | null,
  ): Promise<{ status: number; body: string }>;
  /** Writes the packet's file part (if any) to bodyRef; header null = can't be opened. */
  download(
    url: string,
    mailbox: string,
    keyHex: string,
    bodyRef: string,
  ): Promise<{ status: number; header: string | null; bodyBytes: number }>;
};

export type RelayInfo = { expiryDays: number; maxPacketBytes: number };

export type RelayKeys = { inBox: string; outBox: string; inKey: string; outKey: string };

/**
 * Mailbox ids and AES keys for one pair, from its pairing secret. Each direction has its
 * own, so a packet can't be bounced back to its sender; the server only ever sees the ids.
 */
export function relayKeys(hmac: Hmac, secretHex: string, me: string, peer: string): RelayKeys {
  return {
    outBox: hmac(secretHex, `medfolk-relay-box|${me}|${peer}`),
    inBox: hmac(secretHex, `medfolk-relay-box|${peer}|${me}`),
    outKey: hmac(secretHex, `medfolk-relay-key|${me}|${peer}`),
    inKey: hmac(secretHex, `medfolk-relay-key|${peer}|${me}`),
  };
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d{1,5})?$/;

/**
 * '' for an empty box, the cleaned-up address, or why it can't be used. Plain http only
 * for this computer, and only in development builds (wrangler dev through adb reverse).
 */
export function parseRelayAddress(
  text: string,
  allowLocalHttp: boolean,
): { ok: true; address: string } | { ok: false; reason: 'format' | 'https' } {
  const trimmed = text.trim().replace(/\/+$/, '');
  if (!trimmed) return { ok: true, address: '' };
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^/?#\s@]+)(\/[^?#\s]*)?$/i.exec(trimmed);
  if (!match) return { ok: false, reason: 'format' };
  const scheme = match[1]!.toLowerCase();
  const host = match[2]!.toLowerCase();
  if (!/^[a-z0-9.-]+(:\d{1,5})?$|^\[[0-9a-f:]+\](:\d{1,5})?$/.test(host)) {
    return { ok: false, reason: 'format' };
  }
  if (scheme !== 'https' && !(scheme === 'http' && allowLocalHttp && LOCAL_HOST.test(host))) {
    return { ok: false, reason: 'https' };
  }
  return { ok: true, address: `${scheme}://${host}${match[3] ?? ''}` };
}

async function timedFetch(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<Response> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    return await fetchFn(url, { ...init, signal: abort.signal });
  } catch {
    throw new RelayError('offline');
  } finally {
    clearTimeout(timer);
  }
}

function errorFor(status: number): RelayError {
  if (status === 507) return new RelayError('full');
  if (status === 413) return new RelayError('tooBig');
  return new RelayError('server', String(status));
}

/** Asks the server who it is; throws RelayError('notRelay') for anything else. */
export async function fetchRelayInfo(base: string, fetchFn: typeof fetch): Promise<RelayInfo> {
  const res = await timedFetch(fetchFn, `${base}/v1/info`, { method: 'GET' });
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (
    !res.ok ||
    body?.service !== 'medfolk-relay' ||
    body.api !== 1 ||
    typeof body.expiryDays !== 'number' ||
    !(body.expiryDays > 0) ||
    typeof body.maxPacketBytes !== 'number' ||
    !(body.maxPacketBytes > 0)
  ) {
    throw res.ok || res.status === 404 ? new RelayError('notRelay') : errorFor(res.status);
  }
  return { expiryDays: body.expiryDays, maxPacketBytes: body.maxPacketBytes };
}

function isBoxList(value: unknown): value is BoxList {
  const v = value as BoxList | null;
  return (
    !!v &&
    typeof v.delivered === 'number' &&
    Array.isArray(v.packets) &&
    v.packets.every((p) => typeof p?.seq === 'number')
  );
}

export function httpLink(options: {
  base: string;
  keys: RelayKeys;
  sealer: Sealer;
  fetch: typeof fetch;
  /** Where a downloaded packet's file part goes. */
  bodyRef: (seq: number) => string;
}): RelayLink {
  const { base, keys, sealer } = options;

  const call = async (path: string, box: string, method: 'GET' | 'DELETE') => {
    const res = await timedFetch(options.fetch, `${base}${path}`, {
      method,
      headers: { [MAILBOX_HEADER]: box },
    });
    if (!res.ok) throw errorFor(res.status);
    const body = (await res.json().catch(() => null)) as unknown;
    if (body == null) throw new RelayError('server', 'not JSON');
    return body;
  };

  const list = async (box: string) => {
    const body = await call('/v1/packets', box, 'GET');
    if (!isBoxList(body)) throw new RelayError('server', 'bad list');
    return body;
  };

  return {
    inbox: () => list(keys.inBox),
    outbox: () => list(keys.outBox),

    async download(seq) {
      const bodyRef = options.bodyRef(seq);
      const got = await sealer
        .download(`${base}/v1/packets/${seq}`, keys.inBox, keys.inKey, bodyRef)
        .catch(() => {
          throw new RelayError('offline');
        });
      if (got.status === 404) return null;
      if (got.status !== 200) throw errorFor(got.status);
      if (got.header == null) return null;
      try {
        return {
          header: JSON.parse(got.header) as unknown,
          body: got.bodyBytes > 0 ? bodyRef : null,
        };
      } catch {
        return null;
      }
    },

    async remove(upTo) {
      await call(`/v1/packets?upTo=${upTo}`, keys.inBox, 'DELETE');
    },

    async upload(header, file) {
      const res = await sealer
        .upload(
          `${base}/v1/packets`,
          keys.outBox,
          keys.outKey,
          JSON.stringify(header),
          file ?? null,
        )
        .catch(() => {
          throw new RelayError('offline');
        });
      if (res.status !== 201) throw errorFor(res.status);
      let seq: unknown;
      try {
        seq = (JSON.parse(res.body) as { seq?: unknown }).seq;
      } catch {
        // handled below
      }
      if (typeof seq !== 'number') throw new RelayError('server', 'no seq');
      return seq;
    },
  };
}

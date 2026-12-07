import { Directory, File, Paths } from 'expo-file-system';

import { getPeer, listPeers, recordPeerSync } from '@/db/repos/peers';
import { isMerging, onDataWritten } from '@/db/write';
import { checkMissedAlerts } from '@/features/missed-alerts';
import { refreshReminders } from '@/features/reminders';
import { useSettingsStore } from '@/state/settings-store';
import { setRelayBusy, useSyncStore, type RelayStatus } from '@/state/sync-store';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';

import { announceShareEvents } from './feedback';
import { Net } from './net';
import {
  RelayError,
  relayRound,
  type Limits,
  type RelayErrorKind,
  type RoundResult,
} from './relay';
import {
  fetchRelayInfo,
  httpLink,
  parseRelayAddress,
  relayKeys,
  type RelayInfo,
  type Sealer,
} from './relay-http';
import { loadSecrets, secretFor } from './secrets';
import { createSqliteStore, relayPartsDirectory } from './sqlite-store';

// Internet sync runs only while the app is in the foreground: on open, ~30 s after local
// edits, on pull-to-refresh and "Sync now". Merged rows never trigger it.

const AFTER_EDIT_DELAY_MS = 30_000;
const SOON_MS = 2_000;
const INFO_TTL_MS = 60 * 60_000;
const DAY_MS = 86_400_000;
// Chunks of a file that never completed; it is asked for again long before this.
const STALE_PARTS_MS = 30 * DAY_MS;

const sealer: Sealer = {
  upload: (url, mailbox, key, header, file) =>
    Net.relayUpload(
      url,
      mailbox,
      key,
      header,
      file?.ref ?? null,
      file?.offset ?? 0,
      file?.length ?? 0,
    ),
  download: (url, mailbox, key, bodyRef) => Net.relayDownload(url, mailbox, key, bodyRef),
};

const hmac = (keyHex: string, message: string) => Net.hmacSha256(keyHex, message);

/** quiet: the caller shows the outcome. Otherwise only arriving changes get a snackbar. */
type RunOptions = { quiet?: boolean; peerIds?: string[] };

export type InternetSummary = {
  error: RelayErrorKind | null;
  /** Peers a packet came from. */
  heard: string[];
  /** Peers whose packets use another sync schema. */
  mismatch: string[];
  received: number;
};

let active = false;
let stopWrites: (() => void) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let current: Promise<InternetSummary | null> | null = null;
let again: RunOptions | null = null;
let info: { base: string; at: number; value: RelayInfo } | null = null;

export function relayAddress(): string {
  const parsed = parseRelayAddress(useSettingsStore.getState().settings.relayServer, __DEV__);
  return parsed.ok ? parsed.address : '';
}

function setStatus(status: RelayStatus, expiryDays?: number) {
  useSyncStore.setState((s) => ({
    relay: {
      status,
      at: status === 'off' || status === 'checking' ? s.relay.at : Date.now(),
      expiryDays: expiryDays ?? s.relay.expiryDays,
    },
  }));
}

function later(ms: number, options: RunOptions = {}) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    if (active) void syncOverInternet(options);
  }, ms);
}

/** Foreground: checks the server now and after local edits. */
export function startInternetSync() {
  if (active) return;
  active = true;
  stopWrites = onDataWritten(() => {
    if (!isMerging() && relayAddress()) later(AFTER_EDIT_DELAY_MS);
  });
  void syncOverInternet();
}

export function stopInternetSync() {
  active = false;
  if (timer) clearTimeout(timer);
  timer = null;
  stopWrites?.();
  stopWrites = null;
}

/** A share switch or answer: tell the other phone soon. */
export function requestInternetSync() {
  if (relayAddress()) later(SOON_MS);
}

/** Runs one check now (or right after the one running). null when no server is set. */
export function syncOverInternet(options: RunOptions = {}): Promise<InternetSummary | null> {
  if (current) {
    const peerIds =
      again && (!again.peerIds || !options.peerIds)
        ? undefined
        : [...(again?.peerIds ?? []), ...(options.peerIds ?? [])];
    again = { quiet: (again?.quiet ?? true) && options.quiet, peerIds };
    return current;
  }
  current = run(options).finally(() => {
    current = null;
    const next = again;
    again = null;
    if (next) void syncOverInternet(next);
  });
  return current;
}

/** For Settings: is there a Medfolk relay at this address? */
export async function checkRelay(address: string): Promise<RelayStatus> {
  setStatus('checking');
  try {
    const value = await fetchRelayInfo(address, fetch);
    info = { base: address, at: Date.now(), value };
    setStatus('ok', value.expiryDays);
    return 'ok';
  } catch (error) {
    const kind = error instanceof RelayError ? error.kind : 'server';
    setStatus(kind);
    return kind;
  }
}

/**
 * An address from a paired phone (Wi-Fi hello or pairing). Taken only when this phone has
 * none and the person never set or cleared one here.
 */
export function adoptRelayAddress(address: string) {
  const { settings, update } = useSettingsStore.getState();
  if (settings.relayServer || settings.relayServerByUser) return;
  const parsed = parseRelayAddress(address, __DEV__);
  if (!parsed.ok || !parsed.address) return;
  void update('relayServer', parsed.address).then(() => later(SOON_MS));
}

async function limitsFor(base: string): Promise<Limits> {
  if (!info || info.base !== base || Date.now() - info.at > INFO_TTL_MS) {
    info = { base, at: Date.now(), value: await fetchRelayInfo(base, fetch) };
  }
  return {
    expiryMs: info.value.expiryDays * DAY_MS,
    maxPacketBytes: info.value.maxPacketBytes,
  };
}

function incomingDirectory(): Directory {
  const dir = new Directory(Paths.cache, 'relay-in');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

function cleanUp() {
  try {
    for (const entry of incomingDirectory().list()) entry.delete();
    const cutoff = Date.now() - STALE_PARTS_MS;
    for (const entry of relayPartsDirectory().list()) {
      if (entry instanceof File && (entry.modificationTime ?? 0) < cutoff) entry.delete();
    }
  } catch {
    // leftovers are tried again next time
  }
}

async function run(options: RunOptions): Promise<InternetSummary | null> {
  const base = relayAddress();
  if (!base) {
    setStatus('off');
    return null;
  }
  const allPeers = listPeers();
  const peers = allPeers.filter((p) => !options.peerIds || options.peerIds.includes(p.deviceId));
  const summary: InternetSummary = { error: null, heard: [], mismatch: [], received: 0 };
  if (!peers.length) return summary;
  await loadSecrets(allPeers.map((p) => p.deviceId));

  let limits: Limits;
  try {
    limits = await limitsFor(base);
  } catch (error) {
    summary.error = error instanceof RelayError ? error.kind : 'server';
    setStatus(summary.error);
    return summary;
  }

  const store = createSqliteStore();
  const results = new Map<string, RoundResult[]>();
  const pass = async () => {
    for (const peer of peers) {
      const secret = secretFor(peer.deviceId);
      if (!secret) continue;
      const keys = relayKeys(hmac, secret, store.deviceId, peer.deviceId);
      const link = httpLink({
        base,
        keys,
        sealer,
        fetch,
        bodyRef: (seq) =>
          new File(incomingDirectory(), `${keys.inBox.slice(0, 16)}-${seq}.bin`).uri,
      });
      setRelayBusy(peer.deviceId, true);
      try {
        const result = await relayRound(store, link, peer.deviceId, limits);
        results.set(peer.deviceId, [...(results.get(peer.deviceId) ?? []), result]);
      } finally {
        setRelayBusy(peer.deviceId, false);
      }
    }
  };
  try {
    await pass();
    const all = () => [...results.values()].flat();
    // Rows merged from one phone go on to the others now, not at the next open.
    if (peers.length > 1 && all().some((r) => r.received > 0)) await pass();

    for (const [peerId, rounds] of results) {
      const received = rounds.reduce((sum, r) => sum + r.received, 0);
      summary.received += received;
      if (rounds.some((r) => r.heard)) {
        summary.heard.push(peerId);
        recordPeerSync(peerId, received, 'internet');
      }
      const name = getPeer(peerId)?.name ?? '';
      announceShareEvents(
        name,
        rounds.flatMap((r) => r.events),
      );
      if (rounds[rounds.length - 1]?.mismatch) summary.mismatch.push(peerId);
    }
    summary.error = all().find((r) => r.error)?.error ?? null;
    setStatus(summary.error ?? 'ok', info?.value.expiryDays);
  } finally {
    cleanUp();
  }

  if (summary.received > 0) {
    void refreshReminders();
    void checkMissedAlerts();
    if (!options.quiet) {
      const only = summary.heard.length === 1 ? getPeer(summary.heard[0]!) : undefined;
      showSnackbar(strings.sync.syncedInternet(only?.name ?? null, summary.received));
    }
  }
  return summary;
}

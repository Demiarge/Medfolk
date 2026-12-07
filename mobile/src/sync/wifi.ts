import { getRandomBytes } from 'expo-crypto';

import { ensureDeviceIdentity, type DeviceIdentity } from '@/db/device';
import {
  getPeer,
  listPeers,
  recordPeerSync,
  removePeer,
  savePeer,
  updatePeerEndpoint,
} from '@/db/repos/peers';
import { onDataWritten } from '@/db/write';
import { checkMissedAlerts } from '@/features/missed-alerts';
import { refreshReminders } from '@/features/reminders';
import { setNearby, setSyncing, useSyncStore, type HostingState } from '@/state/sync-store';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';

import { secureChannel } from './channel';
import { announceShareEvents } from './feedback';
import {
  adoptRelayAddress,
  relayAddress,
  requestInternetSync,
  syncOverInternet,
  type InternetSummary,
} from './internet';
import { connect, lineConnection, Net } from './net';
import {
  codeKey,
  isPairingLine,
  PairError,
  parseQr,
  runPairing,
  type PairCrypto,
  type PairMethod,
  type SharedProfile,
  type PairOutcome,
} from './pairing';
import { deleteSecret, loadSecrets, saveSecret, secretFor } from './secrets';
import { runSession, SyncError, type HelloExtras, type SessionResult } from './session';
import type { ShareRow } from './sharing';
import { createSqliteStore, readShares, saveShareChange } from './sqlite-store';
import type { LineConnection } from './types';

const SERVICE_TYPE = '_medfolk._tcp';
const FIRST_LINE_TIMEOUT_MS = 10_000;
const AFTER_EDIT_DELAY_MS = 5_000;
// Discovery can report the same phone several times; don't sync on every report.
const AUTO_SYNC_GAP_MS = 30_000;
const MAX_WRONG_CODES = 5;

const hmac = (keyHex: string, message: string) => Net.hmacSha256(keyHex, message);
const hello = (): HelloExtras => ({ relay: relayAddress(), onRelay: adoptRelayAddress });
const pairCrypto: PairCrypto = {
  hmac,
  keyPair: () => Net.ecdhKeyPair(),
  shared: (id, pub) => Net.ecdhShared(id, pub),
  forget: (id) => Net.forgetKeyPair(id),
};

function randomHex(bytes: number): string {
  return Array.from(getRandomBytes(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomCode(): string {
  // Rejection sampling keeps all codes equally likely.
  for (;;) {
    const b = getRandomBytes(4);
    const n = ((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0;
    if (n < 4_294_000_000) return String(n % 1_000_000).padStart(6, '0');
  }
}

type Found = { host: string; port: number; serviceName: string; pairing: boolean; name: string };

type Hosting = { token: string; code: string; wrong: number; busy: boolean };

const found = new Map<string, Found>();
const sessions = new Map<string, { direction: 'out' | 'in'; token: object }>();
const lastAttempt = new Map<string, number>();
let me: DeviceIdentity | null = null;
let port: number | null = null;
let running = false;
let starting: Promise<void> | null = null;
let hosting: Hosting | null = null;
let subscriptions: { remove(): void }[] = [];
let stopWrites: (() => void) | null = null;
let editTimer: ReturnType<typeof setTimeout> | null = null;

function advertise() {
  if (!me || port == null) return;
  const txt: Record<string, string> = { id: me.id, name: me.name.slice(0, 60) };
  if (hosting) txt.pair = '1';
  Net.advertise(`Medfolk ${me.id.slice(0, 8)}`, SERVICE_TYPE, port, txt).catch(() => {
    // NSD can fail on some networks; the last known address still works.
  });
}

function setHostingState(next: Partial<HostingState> | null) {
  useSyncStore.setState((s) => ({
    hosting:
      next === null ? null : { ...(s.hosting ?? { qr: null, code: '', note: null }), ...next },
  }));
}

function askToAllow(
  peerName: string,
  theirShares: SharedProfile[],
  myShares: SharedProfile[],
): Promise<boolean> {
  return new Promise((resolve) => {
    useSyncStore.getState().confirm?.resolve(false);
    useSyncStore.setState({
      confirm: {
        peerName,
        theirShares,
        myShares,
        resolve: (allowed) => {
          useSyncStore.setState({ confirm: null });
          resolve(allowed);
        },
      },
    });
  });
}

/** Starts the server, NSD and auto-sync while the app is in the foreground. */
export function startWifiSync(): Promise<void> {
  if (running) return Promise.resolve();
  starting ??= (async () => {
    try {
      me = await ensureDeviceIdentity();
      await loadSecrets(listPeers().map((p) => p.deviceId));
      subscriptions = [
        Net.addListener('onConnection', ({ id, host }) => acceptConnection(id, host)),
        Net.addListener('onServiceFound', onServiceFound),
        Net.addListener('onServiceLost', ({ name }) => {
          for (const [id, f] of found) {
            if (f.serviceName === name) {
              found.delete(id);
              setNearby(id, false);
            }
          }
        }),
      ];
      port = await Net.startServer();
      running = true;
      advertise();
      Net.startDiscovery(SERVICE_TYPE);
      stopWrites = onDataWritten(scheduleAfterEdit);
      void syncAll({ quiet: true });
    } catch {
      stopWifiSync();
    } finally {
      starting = null;
    }
  })();
  return starting;
}

export function stopWifiSync() {
  running = false;
  if (editTimer) clearTimeout(editTimer);
  editTimer = null;
  stopWrites?.();
  stopWrites = null;
  subscriptions.forEach((s) => s.remove());
  subscriptions = [];
  try {
    Net.stopDiscovery();
    Net.stopAdvertising();
    Net.stopServer();
  } catch {
    // already stopped
  }
  port = null;
  found.clear();
  useSyncStore.setState({ nearby: {} });
}

function scheduleAfterEdit() {
  // Merging rows from a peer writes too; don't bounce those straight back.
  if (sessions.size > 0) return;
  if (editTimer) clearTimeout(editTimer);
  editTimer = setTimeout(() => {
    editTimer = null;
    void syncAll({ quiet: true });
  }, AFTER_EDIT_DELAY_MS);
}

function onServiceFound(service: {
  name: string;
  host: string;
  port: number;
  txt: Record<string, string>;
}) {
  const id = service.txt.id;
  if (!id || !me || id === me.id || !service.host) return;
  found.set(id, {
    host: service.host,
    port: service.port,
    serviceName: service.name,
    pairing: service.txt.pair === '1',
    name: service.txt.name ?? '',
  });
  if (!getPeer(id)) return;
  updatePeerEndpoint(id, service.host, service.port);
  setNearby(id, true);
  if (Date.now() - (lastAttempt.get(id) ?? 0) > AUTO_SYNC_GAP_MS) {
    void syncWith(id, { quiet: true });
  }
}

// ---- sync ----------------------------------------------------------------

type SyncOptions = { quiet?: boolean };

async function finishSession(peerId: string, result: SessionResult, options: SyncOptions) {
  recordPeerSync(peerId, result.received, 'wifi');
  if (result.received > 0) {
    void refreshReminders();
    void checkMissedAlerts();
  }
  const name = getPeer(peerId)?.name ?? '';
  announceShareEvents(name, result.events);
  if (result.ignored > 0 && __DEV__) {
    console.warn(`sync: ${name} sent ${result.ignored} rows of profiles not shared with it`);
  }
  if (!options.quiet || result.received > 0) {
    showSnackbar(strings.sync.synced(name, result.received, result.ignored));
  }
  // A share was just accepted or changed: its data moves in the next session.
  if (result.sharesChanged) setTimeout(() => void syncWith(peerId, { quiet: true }), 1500);
}

/** Share switches and answers call this so the other phone hears about it soon. */
export function requestSync(peerId: string) {
  lastAttempt.delete(peerId);
  void syncWith(peerId, { quiet: true });
  requestInternetSync();
}

function reportFailure(peerId: string, error: unknown, options: SyncOptions) {
  const name = getPeer(peerId)?.name ?? '';
  if (error instanceof SyncError && error.reason === 'schema') {
    showSnackbar(strings.sync.versionMismatch(name));
  } else if (!options.quiet) {
    showSnackbar(
      error instanceof SyncError && error.reason !== 'closed'
        ? strings.sync.failed(name)
        : strings.sync.notReachable(name),
    );
  }
}

async function track<T>(peerId: string, direction: 'out' | 'in', run: () => Promise<T>) {
  const token = {};
  sessions.set(peerId, { direction, token });
  setSyncing(peerId, true);
  try {
    return await run();
  } finally {
    if (sessions.get(peerId)?.token === token) {
      sessions.delete(peerId);
      setSyncing(peerId, false);
    }
  }
}

/** Whether `token` still owns the peer's session (it may have been replaced). */
const owns = (peerId: string, token: object | undefined) => sessions.get(peerId)?.token === token;

function internetMessage(net: InternetSummary, name: string | null): string {
  if (net.error) return strings.sync.serverProblem(net.error);
  if (name != null && net.mismatch.length) return strings.sync.versionMismatch(name);
  return strings.sync.checkedInternet(name, net.received);
}

/** Wi-Fi, and the internet when a server is set. Quiet calls only do Wi-Fi. */
export async function syncWith(peerId: string, options: SyncOptions = {}): Promise<boolean> {
  if (options.quiet || !relayAddress()) return syncWifi(peerId, options);
  const name = getPeer(peerId)?.name ?? '';
  const [wifiOk, net] = await Promise.all([
    syncWifi(peerId, { quiet: true }),
    syncOverInternet({ quiet: true, peerIds: [peerId] }),
  ]);
  if (wifiOk) {
    showSnackbar(strings.sync.synced(name, getPeer(peerId)?.lastSyncChanges ?? 0));
  } else if (net) {
    showSnackbar(internetMessage(net, name));
  } else {
    showSnackbar(strings.sync.notReachable(name));
  }
  return wifiOk || (net != null && !net.error);
}

async function syncWifi(peerId: string, options: SyncOptions): Promise<boolean> {
  if (!running || !me || sessions.has(peerId)) return false;
  const peer = getPeer(peerId);
  const secret = secretFor(peerId);
  if (!peer || !secret) return false;
  const seen = found.get(peerId);
  const host = seen?.host ?? peer.lastHost;
  const peerPort = seen?.port ?? peer.lastPort;
  lastAttempt.set(peerId, Date.now());
  if (!host || peerPort == null) {
    if (!options.quiet) showSnackbar(strings.sync.notReachable(peer.name));
    return false;
  }
  const self = me;
  let token: object | undefined;
  try {
    const result = await track(peerId, 'out', async () => {
      token = sessions.get(peerId)?.token;
      const conn = await connect(host, peerPort);
      const channel = secureChannel(conn, { me: self.id, peerId, secretFor, hmac });
      return runSession(createSqliteStore(), channel, peerId, Date.now, hello());
    });
    await finishSession(peerId, result, options);
    return true;
  } catch (error) {
    // Replaced by the peer's own incoming session; that one reports.
    if (sessions.has(peerId) && !owns(peerId, token)) return false;
    setNearby(peerId, false);
    reportFailure(peerId, error, options);
    return false;
  }
}

export async function syncAll(options: SyncOptions = {}): Promise<number> {
  if (!running) await startWifiSync();
  const peers = listPeers();
  if (!peers.length) {
    if (!options.quiet) showSnackbar(strings.sync.noPeers);
    return 0;
  }
  const internet = options.quiet ? null : syncOverInternet({ quiet: true });
  const results = await Promise.all(peers.map((p) => syncWifi(p.deviceId, { quiet: true })));
  const net = await internet;
  const ok = results.filter(Boolean).length;
  if (!options.quiet && ok === 0) {
    showSnackbar(net ? internetMessage(net, null) : strings.sync.nothingNearby);
  }
  if (!options.quiet && ok > 0 && peers.length > 0) {
    // Per-peer snackbars were quiet; show the last one now.
    const synced = peers.filter((_, i) => results[i]);
    const last = getPeer(synced[synced.length - 1]!.deviceId);
    if (last) showSnackbar(strings.sync.synced(last.name, last.lastSyncChanges ?? 0));
  }
  return ok;
}

// ---- incoming ------------------------------------------------------------

function acceptConnection(id: number, host: string) {
  const conn = lineConnection(id);
  const timer = setTimeout(() => conn.close(), FIRST_LINE_TIMEOUT_MS);
  const offClose = conn.onClose(() => clearTimeout(timer));
  const offLine = conn.onLine((first) => {
    offLine();
    offClose();
    clearTimeout(timer);
    conn.unshift(first);
    if (isPairingLine(first)) void hostPairing(conn);
    else acceptSync(conn, first, host);
  });
}

function acceptSync(conn: LineConnection, first: string, host: string) {
  let from: unknown;
  try {
    from = (JSON.parse(first) as { from?: unknown }).from;
  } catch {
    // fall through to close
  }
  if (!me || typeof from !== 'string' || !secretFor(from) || !getPeer(from)) {
    conn.close();
    return;
  }
  const peerId = from;
  const current = sessions.get(peerId);
  // Both phones dialled each other at once: the lower device id's call wins.
  if (current && (current.direction === 'in' || me.id < peerId)) {
    conn.close();
    return;
  }
  setNearby(peerId, true);
  lastAttempt.set(peerId, Date.now());
  const self = me;
  track(peerId, 'in', () => {
    const channel = secureChannel(conn, { me: self.id, peerId, secretFor, hmac });
    return runSession(createSqliteStore(), channel, peerId, Date.now, hello());
  }).then(
    (result) => {
      const peer = getPeer(peerId);
      if (peer?.lastPort != null) updatePeerEndpoint(peerId, host, peer.lastPort);
      return finishSession(peerId, result, { quiet: true });
    },
    (error: unknown) => reportFailure(peerId, error, { quiet: true }),
  );
}

// ---- pairing -------------------------------------------------------------

async function completePairing(outcome: PairOutcome, endpoint?: { host: string; port: number }) {
  await saveSecret(outcome.peerId, outcome.secret);
  // Both people allowed with both lists on screen, so these shares start right away.
  const now = Date.now();
  const row = (p: SharedProfile, direction: 'in' | 'out'): ShareRow => ({
    profileId: p.id,
    peerId: outcome.peerId,
    state: 'active',
    direction,
    profileName: p.name,
    notify: null,
    sharedAt: now,
    backfillDone: false,
  });
  saveShareChange({
    upsert: [
      ...outcome.myShares.map((p) => row(p, 'out')),
      ...outcome.theirShares.map((p) => row(p, 'in')),
    ],
    remove: [],
    events: [],
  });
  const seen = found.get(outcome.peerId);
  savePeer({
    deviceId: outcome.peerId,
    name: outcome.peerName,
    host: endpoint?.host ?? seen?.host,
    port: endpoint?.port ?? seen?.port,
  });
  useSyncStore.setState({
    lastPaired: { peerId: outcome.peerId, name: outcome.peerName, at: Date.now() },
  });
  if (outcome.peerRelay) adoptRelayAddress(outcome.peerRelay);
}

/** Shows this phone's code. Returns false if Wi-Fi isn't up. */
export async function startHosting(): Promise<boolean> {
  await startWifiSync();
  if (!running || !me || port == null) return false;
  const ip = Net.localIpAddress();
  const token = randomHex(16);
  hosting = { token, code: randomCode(), wrong: 0, busy: false };
  setHostingState({
    code: hosting.code,
    note: null,
    qr: ip ? JSON.stringify({ v: 1, id: me.id, name: me.name, host: ip, port, token }) : null,
  });
  advertise();
  return ip != null;
}

export function stopHosting() {
  hosting = null;
  setHostingState(null);
  useSyncStore.getState().confirm?.resolve(false);
  if (running) advertise();
}

async function hostPairing(conn: LineConnection) {
  const h = hosting;
  if (!h || h.busy || !me) {
    conn.close();
    return;
  }
  h.busy = true;
  try {
    const outcome = await runPairing({
      role: 'host',
      conn,
      me,
      nonce: randomHex(16),
      crypto: pairCrypto,
      keys: { qr: h.token, code: codeKey(h.code) },
      share: useSyncStore.getState().pairShare,
      relay: relayAddress(),
      confirm: askToAllow,
    });
    await completePairing(outcome);
  } catch (error) {
    if (error instanceof PairError && error.reason === 'wrong-code' && hosting === h) {
      h.wrong++;
      if (h.wrong >= MAX_WRONG_CODES) {
        h.code = randomCode();
        h.wrong = 0;
        setHostingState({ code: h.code, note: 'codeChanged' });
      }
    }
  } finally {
    h.busy = false;
  }
}

export type PairResult = { ok: true; name: string } | { ok: false; message: string };

function pairMessage(error: unknown): string {
  if (!(error instanceof PairError)) return strings.sync.notFound;
  switch (error.reason) {
    case 'nothing-shared':
      return strings.sync.nothingShared;
    case 'wrong-code':
      return strings.sync.wrongCode;
    case 'declined':
      return strings.sync.declined;
    default:
      return strings.sync.pairFailed;
  }
}

async function pairAsGuest(
  host: string,
  peerPort: number,
  method: PairMethod,
  key: string,
): Promise<PairOutcome> {
  if (!me) throw new Error('not started');
  const conn = await connect(host, peerPort);
  const outcome = await runPairing({
    role: 'guest',
    conn,
    me,
    nonce: randomHex(16),
    crypto: pairCrypto,
    method,
    key,
    share: useSyncStore.getState().pairShare,
    relay: relayAddress(),
    confirm: askToAllow,
  });
  await completePairing(outcome, { host, port: peerPort });
  // Give the host a moment to store its copy of the secret.
  setTimeout(() => void syncWith(outcome.peerId), 1500);
  return outcome;
}

export async function pairWithQr(text: string): Promise<PairResult> {
  const qr = parseQr(text);
  if (!qr) return { ok: false, message: strings.sync.badQr };
  await startWifiSync();
  if (!running) return { ok: false, message: strings.sync.noWifi };
  try {
    const outcome = await pairAsGuest(qr.host, qr.port, 'qr', qr.token);
    return { ok: true, name: outcome.peerName };
  } catch (error) {
    // The QR's address may be stale; try where discovery saw that phone.
    const seen = found.get(qr.id);
    if (!(error instanceof PairError) && seen && seen.host !== qr.host) {
      try {
        const outcome = await pairAsGuest(seen.host, seen.port, 'qr', qr.token);
        return { ok: true, name: outcome.peerName };
      } catch (retryError) {
        return { ok: false, message: pairMessage(retryError) };
      }
    }
    return { ok: false, message: pairMessage(error) };
  }
}

const waitMs = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function pairWithCode(code: string): Promise<PairResult> {
  await startWifiSync();
  if (!running) return { ok: false, message: strings.sync.noWifi };
  let candidates: Found[] = [];
  // Discovery takes a few seconds after the screen opens.
  for (let i = 0; i < 8; i++) {
    candidates = [...found.values()].filter((f) => f.pairing);
    if (candidates.length) break;
    await waitMs(1000);
  }
  if (!candidates.length) return { ok: false, message: strings.sync.notFound };
  let lastError: unknown = null;
  for (const c of candidates) {
    try {
      const outcome = await pairAsGuest(c.host, c.port, 'code', codeKey(code));
      return { ok: true, name: outcome.peerName };
    } catch (error) {
      lastError = error;
      if (error instanceof PairError && error.reason === 'declined') break;
    }
  }
  return { ok: false, message: pairMessage(lastError) };
}

export async function unpair(peerId: string) {
  removePeer(peerId);
  saveShareChange({ upsert: [], remove: readShares(peerId), events: [] });
  setNearby(peerId, false);
  await deleteSecret(peerId);
}

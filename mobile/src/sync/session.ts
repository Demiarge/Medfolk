import { isValidWireRow } from './merge';
import {
  backfillProfiles,
  delivered,
  isControlItem,
  outgoingControl,
  receiveControl,
  type ControlItem,
  type ShareEvent,
} from './sharing';
import { SYNC_SCHEMA_VERSION, type Channel, type Message, type SyncStore } from './types';

const BATCH = 200;
// ~48 KB of base64 per line keeps each message small.
const PHOTO_CHUNK = 48 * 1024;
const IDLE_TIMEOUT_MS = 30_000;

export type SessionResult = {
  peerId: string;
  /** Rows from the peer that changed this phone. */
  received: number;
  /** Rows offered to the peer. */
  sent: number;
  /** Rows the peer sent for profiles not shared with it; dropped. */
  ignored: number;
  photosReceived: number;
  /** Share offers, answers and unshares that arrived. */
  events: ShareEvent[];
  /** A share became active or changed: sync again soon so its data moves now. */
  sharesChanged: boolean;
};

/** The internet sync server address travels in the hello; older phones ignore it. */
export type HelloExtras = { relay?: string; onRelay?: (address: string) => void };

export class SyncError extends Error {
  constructor(readonly reason: 'schema' | 'timeout' | 'closed' | 'protocol' | 'peer') {
    super(`Sync failed: ${reason}`);
  }
}

/**
 * One symmetric sync exchange. Both phones run this same code:
 * hello + control -> changes for shared profiles (backfill first) -> merge -> ack -> files -> bye.
 */
export function runSession(
  store: SyncStore,
  channel: Channel,
  peerId: string,
  now: () => number = Date.now,
  extras: HelloExtras = {},
): Promise<SessionResult> {
  return new Promise((resolve, reject) => {
    let received = 0;
    let sent = 0;
    let ignored = 0;
    let photosReceived = 0;
    let theirLastSeq = 0;
    let changesDoneIn = false;
    let ackIn = false;
    let photosDoneIn = false;
    let photosDoneOut = false;
    let needSent = false;
    let finished = false;
    let byeSent = false;
    let byeIn = false;
    let sharesChanged = false;
    const events: ShareEvent[] = [];
    let backfilled = new Set<string>();
    const pendingPhotos = new Map<string, string[]>();
    const wanted = new Set<string>();
    const writing = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | null = null;

    const controlSent: ControlItem[] = outgoingControl(store.shares(peerId));
    if (controlSent.some((c) => c.kind !== 'offer')) sharesChanged = true;

    const finish = (error?: SyncError) => {
      if (finished) return;
      finished = true;
      if (timer) clearTimeout(timer);
      unsubscribe();
      unsubscribeClose();
      if (error) {
        channel.close();
        reject(error);
        return;
      }
      store.saveShares(delivered(store.shares(peerId), controlSent));
      resolve({ peerId, received, sent, ignored, photosReceived, events, sharesChanged });
    };

    const touch = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => finish(new SyncError('timeout')), IDLE_TIMEOUT_MS);
    };

    // Close only after both sides said bye, so neither cuts off the other's last writes.
    const maybeDone = () => {
      const allDone =
        changesDoneIn &&
        ackIn &&
        photosDoneIn &&
        photosDoneOut &&
        wanted.size === 0 &&
        writing.size === 0;
      if (allDone && !byeSent) {
        byeSent = true;
        channel.send({ type: 'bye' });
      }
      if (byeSent && byeIn) {
        finish();
        channel.close();
      }
    };

    const sendChanges = (after: number) => {
      // A newly shared profile first gets everything the peer's cursor already passed.
      backfilled = backfillProfiles(store.shares(peerId));
      if (backfilled.size) {
        let cursor = 0;
        for (;;) {
          const batch = store.backfillRows(peerId, backfilled, cursor, after, BATCH);
          sent += batch.rows.length;
          if (batch.rows.length) {
            channel.send({ type: 'changes', rows: batch.rows, lastSeq: after, done: false });
          }
          cursor = batch.lastSeq;
          if (!batch.more) break;
        }
      }
      let cursor = after;
      for (;;) {
        const batch = store.changesSince(peerId, cursor, BATCH);
        sent += batch.rows.length;
        cursor = Math.max(batch.lastSeq, cursor);
        channel.send({ type: 'changes', rows: batch.rows, lastSeq: cursor, done: !batch.more });
        if (!batch.more) break;
      }
    };

    const requestPhotos = () => {
      if (needSent) return;
      needSent = true;
      const ids = store.missingPhotos(peerId);
      ids.forEach((id) => wanted.add(id));
      channel.send({ type: 'photosNeed', ids });
    };

    const sendPhotos = async (ids: string[]) => {
      for (const id of ids) {
        const data = await store.readPhoto(peerId, id);
        if (data == null) continue;
        const total = Math.max(1, Math.ceil(data.length / PHOTO_CHUNK));
        for (let i = 0; i < total; i++) {
          channel.send({
            type: 'photo',
            id,
            index: i,
            total,
            data: data.slice(i * PHOTO_CHUNK, (i + 1) * PHOTO_CHUNK),
          });
        }
      }
      channel.send({ type: 'photosDone' });
      photosDoneOut = true;
      maybeDone();
    };

    const onMessage = (msg: Message) => {
      if (finished) return;
      touch();
      switch (msg.type) {
        case 'hello':
          if (msg.deviceId !== peerId) return finish(new SyncError('peer'));
          if (msg.schema !== SYNC_SCHEMA_VERSION) {
            channel.send({ type: 'error', reason: 'schema' });
            return finish(new SyncError('schema'));
          }
          if (typeof msg.relay === 'string' && msg.relay) extras.onRelay?.(msg.relay);
          sendChanges(msg.after);
          return;
        case 'control': {
          const items = Array.isArray(msg.items) ? msg.items.filter(isControlItem) : [];
          for (const item of items) {
            const change = receiveControl(store.shares(peerId), peerId, item, now());
            if (change.upsert.length || change.remove.length) sharesChanged = true;
            store.saveShares(change);
            events.push(...change.events);
          }
          return;
        }
        case 'changes': {
          const rows = Array.isArray(msg.rows) ? msg.rows.filter(isValidWireRow) : [];
          const result = store.apply(peerId, rows);
          received += result.applied;
          ignored += result.ignored;
          theirLastSeq = Math.max(theirLastSeq, msg.lastSeq);
          if (msg.done) {
            changesDoneIn = true;
            store.setReceivedSeq(peerId, theirLastSeq);
            channel.send({ type: 'ack', seq: theirLastSeq });
            requestPhotos();
          }
          return;
        }
        case 'ack': {
          ackIn = true;
          store.setSentSeq(peerId, msg.seq);
          const done = store.shares(peerId).filter((r) => backfilled.has(r.profileId));
          if (done.length) {
            store.saveShares({
              upsert: done.map((r) => ({ ...r, backfillDone: true })),
              remove: [],
              events: [],
            });
          }
          maybeDone();
          return;
        }
        case 'photosNeed':
          void sendPhotos(Array.isArray(msg.ids) ? msg.ids : []);
          return;
        case 'photo': {
          const parts = pendingPhotos.get(msg.id) ?? [];
          parts[msg.index] = msg.data;
          pendingPhotos.set(msg.id, parts);
          if (parts.filter((p) => p != null).length === msg.total) {
            pendingPhotos.delete(msg.id);
            writing.add(msg.id);
            void store.writePhoto(msg.id, parts.join('')).then((ok) => {
              if (ok) photosReceived++;
              writing.delete(msg.id);
              wanted.delete(msg.id);
              maybeDone();
            });
          }
          return;
        }
        case 'photosDone':
          photosDoneIn = true;
          // Whatever didn't arrive will be asked for again next time.
          for (const id of [...wanted]) {
            if (!pendingPhotos.has(id) && !writing.has(id)) wanted.delete(id);
          }
          maybeDone();
          return;
        case 'bye':
          byeIn = true;
          maybeDone();
          return;
        case 'error':
          return finish(new SyncError(msg.reason === 'schema' ? 'schema' : 'protocol'));
      }
    };

    const unsubscribe = channel.onMessage(onMessage);
    const unsubscribeClose = channel.onClose(() => {
      if (!finished) finish(new SyncError('closed'));
    });

    touch();
    channel.send({
      type: 'hello',
      deviceId: store.deviceId,
      schema: SYNC_SCHEMA_VERSION,
      after: store.receivedSeq(peerId),
      ...(extras.relay ? { relay: extras.relay } : {}),
    });
    if (controlSent.length) channel.send({ type: 'control', items: controlSent });
  });
}

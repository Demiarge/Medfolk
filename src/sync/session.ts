import { isValidWireRow } from './merge';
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
  photosReceived: number;
};

export class SyncError extends Error {
  constructor(readonly reason: 'schema' | 'timeout' | 'closed' | 'protocol' | 'peer') {
    super(`Sync failed: ${reason}`);
  }
}

/**
 * One symmetric sync exchange. Both phones run this same code:
 * hello -> changes since the peer's cursor -> merge -> ack -> missing photos.
 */
export function runSession(
  store: SyncStore,
  channel: Channel,
  peerId: string,
): Promise<SessionResult> {
  return new Promise((resolve, reject) => {
    let received = 0;
    let sent = 0;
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
    const pendingPhotos = new Map<string, string[]>();
    const wanted = new Set<string>();
    const writing = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | null = null;

    const finish = (error?: SyncError) => {
      if (finished) return;
      finished = true;
      if (timer) clearTimeout(timer);
      unsubscribe();
      unsubscribeClose();
      if (error) {
        channel.close();
        reject(error);
      } else {
        resolve({ peerId, received, sent, photosReceived });
      }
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
      let cursor = after;
      for (;;) {
        const { rows, lastSeq } = store.changesSince(cursor, BATCH);
        const done = rows.length < BATCH;
        sent += rows.length;
        channel.send({ type: 'changes', rows, lastSeq: Math.max(lastSeq, cursor), done });
        cursor = Math.max(lastSeq, cursor);
        if (done) break;
      }
    };

    const requestPhotos = () => {
      if (needSent) return;
      needSent = true;
      const ids = store.missingPhotos();
      ids.forEach((id) => wanted.add(id));
      channel.send({ type: 'photosNeed', ids });
    };

    const sendPhotos = async (ids: string[]) => {
      for (const id of ids) {
        const data = await store.readPhoto(id);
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
          sendChanges(msg.after);
          return;
        case 'changes': {
          const rows = Array.isArray(msg.rows) ? msg.rows.filter(isValidWireRow) : [];
          received += store.apply(rows);
          theirLastSeq = Math.max(theirLastSeq, msg.lastSeq);
          if (msg.done) {
            changesDoneIn = true;
            store.setReceivedSeq(peerId, theirLastSeq);
            channel.send({ type: 'ack', seq: theirLastSeq });
            requestPhotos();
          }
          return;
        }
        case 'ack':
          ackIn = true;
          store.setSentSeq(peerId, msg.seq);
          maybeDone();
          return;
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
    });
  });
}

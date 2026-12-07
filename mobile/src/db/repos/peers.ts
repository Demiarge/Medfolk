import { asc, eq } from 'drizzle-orm';

import { db } from '../client';
import { useDbQuery } from '../live';
import { peers, relayPeers, syncState } from '../schema';

export type Peer = typeof peers.$inferSelect;

export function listPeers(): Peer[] {
  return db.select().from(peers).orderBy(asc(peers.pairedAt)).all();
}

export function getPeer(deviceId: string): Peer | undefined {
  return db.select().from(peers).where(eq(peers.deviceId, deviceId)).get();
}

export function usePeers(): Peer[] {
  return useDbQuery([peers], listPeers);
}

export function savePeer(p: { deviceId: string; name: string; host?: string; port?: number }) {
  const values = {
    deviceId: p.deviceId,
    name: p.name,
    lastHost: p.host ?? null,
    lastPort: p.port ?? null,
    pairedAt: Date.now(),
  };
  db.insert(peers).values(values).onConflictDoUpdate({ target: peers.deviceId, set: values }).run();
}

export function updatePeerEndpoint(deviceId: string, host: string, port: number, name?: string) {
  const current = getPeer(deviceId);
  if (!current) return;
  if (current.lastHost === host && current.lastPort === port && (!name || name === current.name)) {
    return;
  }
  db.update(peers)
    .set({ lastHost: host, lastPort: port, ...(name ? { name } : {}) })
    .where(eq(peers.deviceId, deviceId))
    .run();
}

export function recordPeerSync(deviceId: string, changes: number, via: 'wifi' | 'internet') {
  db.update(peers)
    .set({ lastSyncAt: Date.now(), lastSyncChanges: changes, lastSyncVia: via })
    .where(eq(peers.deviceId, deviceId))
    .run();
}

/** The cursor goes too, so pairing again later starts a full exchange. */
export function removePeer(deviceId: string) {
  db.transaction((tx) => {
    tx.delete(peers).where(eq(peers.deviceId, deviceId)).run();
    tx.delete(syncState).where(eq(syncState.peerId, deviceId)).run();
    tx.delete(relayPeers).where(eq(relayPeers.peerId, deviceId)).run();
  });
}

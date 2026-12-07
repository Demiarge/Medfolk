import { and, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';
import { addDatabaseChangeListener } from 'expo-sqlite';

import type { RemovalAnswer } from '@/domain/constants';
import { todayLocal } from '@/domain/dates';
import {
  findHolders,
  nextOwnRow,
  parseLinks,
  phonesToAsk,
  requestsForMe,
  type Holder,
  type HolderRow,
  type RemovalRequest,
} from '@/sync/holders';
import { isActive, type ShareRow } from '@/sync/sharing';

import { db } from '../client';
import { readDeviceName } from '../device';
import { useDbQuery } from '../live';
import { peers, profileHolders, profileShares, profiles, removalRequests } from '../schema';
import { currentDeviceId, write, type Writer } from '../write';

export type Holders = {
  me: string;
  /** profile id -> other phones with a copy, nearest first */
  byProfile: Map<string, Holder[]>;
  requests: RemovalRequest[];
};

const ownId = (profileId: string, deviceId: string) => `${profileId}:${deviceId}`;

function liveProfileIds(): string[] {
  return db
    .select({ id: profiles.id })
    .from(profiles)
    .where(isNull(profiles.deletedAt))
    .all()
    .map((p) => p.id);
}

function activeShares(): ShareRow[] {
  return (db.select().from(profileShares).all() as ShareRow[]).filter(isActive);
}

function readRequests(): RemovalRequest[] {
  return db.select().from(removalRequests).where(isNull(removalRequests.deletedAt)).all();
}

export function readHolders(): Holders {
  const me = currentDeviceId();
  const names = new Map(
    db
      .select()
      .from(peers)
      .all()
      .map((p) => [p.deviceId, p.name]),
  );
  const shares = activeShares().filter((s) => names.has(s.peerId));
  const rows = new Map<string, HolderRow[]>();
  for (const r of db.select().from(profileHolders).where(isNull(profileHolders.deletedAt)).all()) {
    const list = rows.get(r.profileId) ?? [];
    list.push({ ...r, links: parseLinks(r.links) });
    rows.set(r.profileId, list);
  }
  const byProfile = new Map<string, Holder[]>();
  for (const id of liveProfileIds()) {
    const direct = shares.filter((s) => s.profileId === id).map((s) => s.peerId);
    byProfile.set(id, findHolders(me, direct, names, rows.get(id) ?? []));
  }
  return { me, byProfile, requests: readRequests() };
}

export function useHolders(): Holders {
  return useDbQuery([profileHolders, profileShares, peers, profiles, removalRequests], readHolders);
}

/** Keeps this phone's own rows current and settles requests that need no answer. */
export function refreshHolders() {
  const me = currentDeviceId();
  const name = readDeviceName();
  if (!name) return;
  const shares = activeShares();
  const lastSync = new Map(
    db
      .select()
      .from(peers)
      .all()
      .map((p) => [p.deviceId, p.lastSyncAt]),
  );
  const own = new Map(
    db
      .select()
      .from(profileHolders)
      .where(eq(profileHolders.deviceId, me))
      .all()
      .map((r) => [r.profileId, r]),
  );
  const writes: { profileId: string; row: NonNullable<ReturnType<typeof nextOwnRow>> }[] = [];
  for (const profileId of liveProfileIds()) {
    const links = shares
      .filter((s) => s.profileId === profileId && lastSync.has(s.peerId))
      .map((s) => s.peerId);
    const latest = Math.max(0, ...links.map((id) => lastSync.get(id) ?? 0));
    const current = own.get(profileId);
    const row = nextOwnRow(
      current && { ...current, links: parseLinks(current.links), deleted: !!current.deletedAt },
      name,
      links,
      latest > 0 ? todayLocal(latest) : null,
    );
    if (row) writes.push({ profileId, row });
  }
  const sharing = (profileId: string, peerId: string) =>
    shares.some((s) => s.profileId === profileId && s.peerId === peerId);
  const { settled } = requestsForMe(me, readRequests(), sharing);
  if (!writes.length && !settled.length) return;

  write((w) => {
    for (const { profileId, row } of writes) {
      const id = ownId(profileId, me);
      const values = { ...row, links: JSON.stringify(row.links) };
      if (own.has(profileId)) {
        w.tx
          .update(profileHolders)
          .set({ ...values, ...w.meta(), deletedAt: null })
          .where(eq(profileHolders.id, id))
          .run();
      } else {
        w.tx
          .insert(profileHolders)
          .values({ id, profileId, deviceId: me, ...values, ...w.created() })
          .run();
      }
    }
    for (const r of settled) answer(w, r.id, 'removed');
  });
}

function answer(w: Writer, id: string, value: RemovalAnswer) {
  w.tx
    .update(removalRequests)
    .set({ answer: value, answeredAt: w.now, ...w.meta() })
    .where(and(eq(removalRequests.id, id), isNull(removalRequests.answer)))
    .run();
}

/** Asks the phones that share the profile with `holder` to stop. */
export function requestRemoval(profileId: string, holder: Holder) {
  const me = currentDeviceId();
  const asked = phonesToAsk(me, profileId, holder, readRequests());
  if (!asked.length) return;
  const byName = readDeviceName();
  write((w) => {
    for (const askedId of asked) {
      w.tx
        .insert(removalRequests)
        .values({
          id: randomUUID(),
          profileId,
          targetId: holder.deviceId,
          askedId,
          byId: me,
          byName,
          answer: null,
          answeredAt: null,
          ...w.created(),
        })
        .run();
    }
  });
}

/** The answer covers every open request asked of this phone about the same share. */
export function answerRemoval(request: RemovalRequest, value: RemovalAnswer) {
  const me = currentDeviceId();
  const same = readRequests().filter(
    (r) =>
      r.askedId === me &&
      r.answer == null &&
      r.profileId === request.profileId &&
      r.targetId === request.targetId,
  );
  if (!same.length) return;
  write((w) => {
    for (const r of same) answer(w, r.id, value);
  });
}

let timer: ReturnType<typeof setTimeout> | null = null;
const WATCHED = new Set(['profile_shares', 'peers', 'profiles', 'removal_requests']);

/** Refreshes now and after share, sync or request changes. Returns a stop function. */
export function startHolderUpkeep(): () => void {
  refreshHolders();
  const subscription = addDatabaseChangeListener(({ tableName }) => {
    if (!WATCHED.has(tableName)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      refreshHolders();
    }, 1000);
  });
  return () => {
    subscription.remove();
    if (timer) clearTimeout(timer);
    timer = null;
  };
}

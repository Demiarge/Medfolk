import type { ShareState } from '@/domain/constants';
import type { SyncedTableName } from '@/db/schema';

// Per-profile sharing. One row per (profile, paired phone), local only. The pure
// functions here decide everything; the stores only load and save rows.
//
//   offer_out    I offered this profile; waiting for their answer.
//   offer_in     They offered it; waiting for my answer (shown as a prompt).
//   active       Shared both ways. backfillDone = full history already sent.
//   unshared_in  They stopped sharing; waiting for me to keep or remove my copy.
//
// `notify` is a control message still to deliver (accept / decline / unshare). A row
// with notify 'unshare' or 'decline' is already over locally and is deleted once the
// other phone has the message.

export type ShareRow = {
  profileId: string;
  peerId: string;
  state: ShareState;
  direction: 'in' | 'out';
  profileName: string;
  notify: 'accept' | 'decline' | 'unshare' | null;
  sharedAt: number | null;
  backfillDone: boolean;
};

export type ControlItem =
  | { kind: 'offer'; profileId: string; name: string }
  | { kind: 'accept'; profileId: string }
  | { kind: 'decline'; profileId: string }
  | { kind: 'unshare'; profileId: string };

export type ShareEvent =
  | { kind: 'offered'; profileId: string; name: string }
  | { kind: 'accepted'; profileId: string }
  | { kind: 'declined'; profileId: string; name: string }
  | { kind: 'unshared'; profileId: string; name: string; askKeepOrRemove: boolean };

/** Rows that change, rows to delete, and what to tell the person. */
export type ShareChange = { upsert: ShareRow[]; remove: ShareRow[]; events: ShareEvent[] };

const none = (): ShareChange => ({ upsert: [], remove: [], events: [] });

/** The profile a synced row belongs to; null for the family-wide pharmacy names. */
export function rowProfileId(t: SyncedTableName, r: Record<string, unknown>): string | null {
  if (t === 'profiles') return typeof r.id === 'string' ? r.id : null;
  if (t === 'pharmacies') return null;
  return typeof r.profileId === 'string' ? r.profileId : null;
}

/**
 * Pharmacy names are family-wide; one goes to a peer only if a price entry of a profile
 * shared with that peer uses it.
 */
export function allowedPharmacies(
  priceEntries: readonly Record<string, unknown>[],
  active: ReadonlySet<string>,
): Set<string> {
  const ids = new Set<string>();
  for (const p of priceEntries) {
    if (typeof p.pharmacyId === 'string' && active.has(p.profileId as string))
      ids.add(p.pharmacyId);
  }
  return ids;
}

/**
 * Whether this row may go to (or come from) a peer with these shared profiles. `to` =
 * the peer it would go to: a removal request never goes to the phone it is about.
 */
export function mayShare(
  t: SyncedTableName,
  r: Record<string, unknown>,
  active: ReadonlySet<string>,
  pharmacies: ReadonlySet<string> | null,
  to?: string,
): boolean {
  if (t === 'pharmacies') return pharmacies == null || pharmacies.has(r.id as string);
  if (t === 'removal_requests' && to != null && r.targetId === to) return false;
  const profileId = rowProfileId(t, r);
  return profileId != null && active.has(profileId);
}

export function isActive(row: ShareRow | undefined): boolean {
  return row?.state === 'active' && row.notify !== 'unshare';
}

export function activeProfiles(rows: readonly ShareRow[]): Set<string> {
  return new Set(rows.filter(isActive).map((r) => r.profileId));
}

export function backfillProfiles(rows: readonly ShareRow[]): Set<string> {
  return new Set(rows.filter((r) => isActive(r) && !r.backfillDone).map((r) => r.profileId));
}

/** Control messages to send to this peer at the next session. */
export function outgoingControl(rows: readonly ShareRow[]): ControlItem[] {
  const items: ControlItem[] = [];
  for (const r of rows) {
    if (r.notify) items.push({ kind: r.notify, profileId: r.profileId });
    else if (r.state === 'offer_out') {
      items.push({ kind: 'offer', profileId: r.profileId, name: r.profileName });
    }
  }
  return items;
}

/** After a session finished: delivered notifies are cleared, finished rows go. */
export function delivered(rows: readonly ShareRow[], sent: readonly ControlItem[]): ShareChange {
  const change = none();
  for (const item of sent) {
    if (item.kind === 'offer') continue; // resent until answered
    const row = rows.find((r) => r.profileId === item.profileId);
    if (!row || row.notify !== item.kind) continue;
    if (item.kind === 'accept') change.upsert.push({ ...row, notify: null });
    else change.remove.push(row);
  }
  return change;
}

// ---- local actions -------------------------------------------------------

/** Turning the share switch on for a peer. */
export function shareLocal(
  current: ShareRow | undefined,
  profileId: string,
  peerId: string,
  name: string,
  now: number,
): ShareChange {
  const change = none();
  if (current?.state === 'offer_in') return answerOffer(current, true, now);
  if (isActive(current) || current?.state === 'offer_out') return change;
  change.upsert.push({
    profileId,
    peerId,
    state: 'offer_out',
    direction: 'out',
    profileName: name,
    notify: null,
    sharedAt: null,
    backfillDone: false,
  });
  return change;
}

/** Turning the switch off: an offer is withdrawn, an active share ends on both sides. */
export function stopLocal(current: ShareRow | undefined): ShareChange {
  const change = none();
  if (!current) return change;
  if (current.state === 'offer_out' || current.state === 'active') {
    change.upsert.push({ ...current, notify: 'unshare' });
  } else {
    change.remove.push(current);
  }
  return change;
}

export function answerOffer(current: ShareRow, accept: boolean, now: number): ShareChange {
  const change = none();
  if (current.state !== 'offer_in') return change;
  change.upsert.push(
    accept
      ? { ...current, state: 'active', notify: 'accept', sharedAt: now, backfillDone: false }
      : { ...current, notify: 'decline' },
  );
  return change;
}

/** Keep or remove after the other phone stopped sharing: either way the row goes. */
export function settleUnshared(current: ShareRow): ShareChange {
  return { upsert: [], remove: [current], events: [] };
}

// ---- incoming control ------------------------------------------------------

export function receiveControl(
  rows: readonly ShareRow[],
  peerId: string,
  item: ControlItem,
  now: number,
): ShareChange {
  const change = none();
  const row = rows.find((r) => r.profileId === item.profileId);
  switch (item.kind) {
    case 'offer': {
      // An offer crossing our own decline in the same session is just the old offer again.
      if (!row || row.state === 'unshared_in') {
        change.upsert.push({
          profileId: item.profileId,
          peerId,
          state: 'offer_in',
          direction: 'in',
          profileName: item.name,
          notify: null,
          sharedAt: null,
          backfillDone: false,
        });
        change.events.push({ kind: 'offered', profileId: item.profileId, name: item.name });
      } else if (row.state === 'offer_out' && !row.notify) {
        // Both phones offered the same profile: that's a yes from both.
        change.upsert.push({
          ...row,
          state: 'active',
          notify: 'accept',
          sharedAt: now,
          backfillDone: false,
        });
        change.events.push({ kind: 'accepted', profileId: item.profileId });
      } else if (row.state === 'active' && !row.notify) {
        // They missed our accept; say it again.
        change.upsert.push({ ...row, notify: 'accept' });
      } else if (row.state === 'offer_in' && !row.notify) {
        change.upsert.push({ ...row, profileName: item.name });
      }
      return change;
    }
    case 'accept':
      if (row?.state === 'offer_out' && !row.notify) {
        change.upsert.push({ ...row, state: 'active', sharedAt: now, backfillDone: false });
        change.events.push({ kind: 'accepted', profileId: item.profileId });
      }
      return change;
    case 'decline':
      if (row?.state === 'offer_out' && !row.notify) {
        change.remove.push(row);
        change.events.push({ kind: 'declined', profileId: item.profileId, name: row.profileName });
      }
      return change;
    case 'unshare':
      if (!row || row.state === 'unshared_in') return change;
      if (row.direction === 'in' && row.state === 'active') {
        change.upsert.push({ ...row, state: 'unshared_in', notify: null });
        change.events.push({
          kind: 'unshared',
          profileId: row.profileId,
          name: row.profileName,
          askKeepOrRemove: true,
        });
      } else {
        change.remove.push(row);
        change.events.push({
          kind: 'unshared',
          profileId: row.profileId,
          name: row.profileName,
          askKeepOrRemove: false,
        });
      }
      return change;
  }
}

export function isControlItem(value: unknown): value is ControlItem {
  const v = value as Partial<ControlItem> & { name?: unknown };
  if (!v || typeof v.profileId !== 'string') return false;
  if (v.kind === 'offer') return typeof v.name === 'string';
  return v.kind === 'accept' || v.kind === 'decline' || v.kind === 'unshare';
}

/** Applies a change to an in-memory list of rows (used by the memory store and tests). */
export function applyChange(rows: readonly ShareRow[], change: ShareChange): ShareRow[] {
  const key = (r: ShareRow) => `${r.profileId}|${r.peerId}`;
  const out = new Map(rows.map((r) => [key(r), r]));
  for (const r of change.remove) out.delete(key(r));
  for (const r of change.upsert) out.set(key(r), r);
  return [...out.values()];
}

import type { RemovalAnswer } from '@/domain/constants';
import type { LocalDate } from '@/domain/dates';

// Who has a copy of a profile. Every phone keeps one synced row per profile it shares
// (profile_holders: its name, the phones it shares the profile with, the day it last
// synced). The rows travel with the profile's data, so a phone learns about phones it
// isn't paired with, but only about those that hold the same profile.

export type HolderRow = {
  deviceId: string;
  deviceName: string;
  links: readonly string[];
  syncedOn: LocalDate | null;
};

export type Holder = {
  deviceId: string;
  name: string;
  /** Paired with this phone and sharing the profile with it. */
  direct: boolean;
  /** Shares between this phone and it (1 = direct). */
  distance: number;
  /** Phones one step closer to this one that it gets the profile through. */
  through: string[];
  /** Phones sharing the profile with it that a removal request can reach (not through it). */
  askable: string[];
  syncedOn: LocalDate | null;
};

export function parseLinks(json: string): string[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Phones with a copy of one profile that this phone reaches through shares, nearest
 * first. `direct` = paired phones this phone actively shares it with. Between two other
 * phones there's a link only if both rows list each other: when a share ends, the phone
 * that was cut off can't update its own row anywhere, but the other one can.
 */
export function findHolders(
  me: string,
  direct: readonly string[],
  names: ReadonlyMap<string, string>,
  rows: readonly HolderRow[],
): Holder[] {
  const byId = new Map(rows.filter((r) => r.deviceId !== me).map((r) => [r.deviceId, r]));
  const neighbours = (id: string): string[] => {
    if (id === me) return [...new Set(direct)].filter((d) => d !== me);
    const row = byId.get(id);
    if (!row) return [];
    return row.links.filter(
      (other) => other !== me && other !== id && !!byId.get(other)?.links.includes(id),
    );
  };
  const distances = (skip?: string): Map<string, number> => {
    const dist = new Map([[me, 0]]);
    const queue = [me];
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i]!;
      for (const next of neighbours(id)) {
        if (next === skip || dist.has(next)) continue;
        dist.set(next, dist.get(id)! + 1);
        queue.push(next);
      }
    }
    return dist;
  };

  const dist = distances();
  const holders: Holder[] = [];
  for (const [id, d] of dist) {
    if (id === me) continue;
    const row = byId.get(id);
    let through: string[] = [];
    let askable: string[] = [];
    if (d > 1) {
      through = neighbours(id).filter((n) => dist.get(n) === d - 1);
      const without = distances(id);
      askable = neighbours(id).filter((n) => without.has(n));
    }
    holders.push({
      deviceId: id,
      name: names.get(id) ?? row?.deviceName ?? '',
      direct: d === 1,
      distance: d,
      through,
      askable,
      syncedOn: row?.syncedOn ?? null,
    });
  }
  return holders.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name));
}

export type OwnRow = { deviceName: string; links: string[]; syncedOn: LocalDate | null };

/**
 * What this phone's own row for a profile should say now, or null to leave it. `lastSync`
 * is the day of the latest sync with a phone it shares the profile with; the row keeps
 * the later day, so it changes at most once a day.
 */
export function nextOwnRow(
  current: (OwnRow & { deleted: boolean }) | undefined,
  deviceName: string,
  links: readonly string[],
  lastSync: LocalDate | null,
): OwnRow | null {
  const sorted = [...new Set(links)].sort();
  if ((!current || current.deleted) && sorted.length === 0) return null;
  const before = current?.syncedOn ?? null;
  const syncedOn = before == null || (lastSync != null && lastSync > before) ? lastSync : before;
  if (
    current &&
    !current.deleted &&
    current.deviceName === deviceName &&
    current.syncedOn === syncedOn &&
    current.links.length === sorted.length &&
    current.links.every((l, i) => l === sorted[i])
  ) {
    return null;
  }
  return { deviceName, links: sorted, syncedOn };
}

// ---- removal requests ---------------------------------------------------------

export type RemovalRequest = {
  id: string;
  profileId: string;
  targetId: string;
  askedId: string;
  byId: string;
  byName: string;
  answer: RemovalAnswer | null;
  createdAt: number;
};

/** Asked phones that still need a request about this holder (none waiting from me). */
export function phonesToAsk(
  me: string,
  profileId: string,
  holder: Holder,
  requests: readonly RemovalRequest[],
): string[] {
  if (holder.direct) return [];
  return holder.askable.filter(
    (asked) =>
      !requests.some(
        (r) =>
          r.byId === me &&
          r.profileId === profileId &&
          r.targetId === holder.deviceId &&
          r.askedId === asked &&
          r.answer == null,
      ),
  );
}

export type RequestState = { askedId: string; answer: RemovalAnswer | null; at: number };

/** My latest request about this holder to each asked phone, oldest first. */
export function myRequests(
  me: string,
  profileId: string,
  targetId: string,
  requests: readonly RemovalRequest[],
): RequestState[] {
  const latest = new Map<string, RemovalRequest>();
  for (const r of requests) {
    if (r.byId !== me || r.profileId !== profileId || r.targetId !== targetId) continue;
    const seen = latest.get(r.askedId);
    if (!seen || r.createdAt > seen.createdAt) latest.set(r.askedId, r);
  }
  return [...latest.values()]
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((r) => ({ askedId: r.askedId, answer: r.answer, at: r.createdAt }));
}

/**
 * Open requests asked of this phone: `prompt` = the next one to show, `settled` = ones
 * already done because it doesn't share the profile with that phone any more.
 */
export function requestsForMe(
  me: string,
  requests: readonly RemovalRequest[],
  sharing: (profileId: string, peerId: string) => boolean,
): { prompt: RemovalRequest | undefined; settled: RemovalRequest[] } {
  const open = requests
    .filter((r) => r.askedId === me && r.answer == null)
    .sort((a, b) => a.createdAt - b.createdAt);
  const settled = open.filter((r) => !sharing(r.profileId, r.targetId));
  return { prompt: open.find((r) => !settled.includes(r)), settled };
}

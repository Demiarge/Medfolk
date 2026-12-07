import { create } from 'zustand';

import type { RelayErrorKind } from '@/sync/relay';

export type HostingState = { qr: string | null; code: string; note: 'codeChanged' | null };

export type SharedProfileItem = { id: string; name: string };

export type PairConfirm = {
  peerName: string;
  theirShares: SharedProfileItem[];
  myShares: SharedProfileItem[];
  resolve: (allowed: boolean) => void;
};

/** The internet sync server as last seen; 'checking' while its address is being tried. */
export type RelayStatus = 'off' | 'checking' | 'ok' | RelayErrorKind;

type SyncState = {
  /** Paired phones seen on this Wi-Fi right now. */
  nearby: Record<string, true>;
  /** Peers with a session running. */
  syncing: Record<string, true>;
  hosting: HostingState | null;
  confirm: PairConfirm | null;
  /** Set when pairing finishes on this phone (either side). */
  lastPaired: { peerId: string; name: string; at: number } | null;
  /** Profiles this phone offers in the pairing it is about to do. */
  pairShare: SharedProfileItem[];
  relay: { status: RelayStatus; at: number | null; expiryDays: number | null };
  /** Peers with an internet round running. */
  relayBusy: Record<string, true>;
};

export const useSyncStore = create<SyncState>(() => ({
  nearby: {},
  syncing: {},
  hosting: null,
  confirm: null,
  lastPaired: null,
  pairShare: [],
  relay: { status: 'off', at: null, expiryDays: null },
  relayBusy: {},
}));

export function setNearby(peerId: string, on: boolean) {
  useSyncStore.setState((s) => {
    if (Boolean(s.nearby[peerId]) === on) return s;
    const nearby = { ...s.nearby };
    if (on) nearby[peerId] = true;
    else delete nearby[peerId];
    return { nearby };
  });
}

export function setSyncing(peerId: string, on: boolean) {
  useSyncStore.setState((s) => {
    const syncing = { ...s.syncing };
    if (on) syncing[peerId] = true;
    else delete syncing[peerId];
    return { syncing };
  });
}

export function setRelayBusy(peerId: string, on: boolean) {
  useSyncStore.setState((s) => {
    const relayBusy = { ...s.relayBusy };
    if (on) relayBusy[peerId] = true;
    else delete relayBusy[peerId];
    return { relayBusy };
  });
}

export const useIsSyncing = () =>
  useSyncStore((s) => Object.keys(s.syncing).length > 0 || Object.keys(s.relayBusy).length > 0);

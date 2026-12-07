import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ListRow } from '@/components/ListRow';
import { SwitchRow } from '@/components/Fields';
import { Sheet } from '@/components/Sheet';
import { TextField } from '@/components/TextField';
import { todayLocal } from '@/domain/dates';
import { db } from '@/db/client';
import { useDbQuery } from '@/db/live';
import { useProfiles } from '@/db/queries';
import { usePeers, type Peer } from '@/db/repos/peers';
import { relayPeers } from '@/db/schema';
import { formatRelativeDate, useFormatters } from '@/format';
import { useNow } from '@/hooks/use-now';
import { useSettingsStore } from '@/state/settings-store';
import { useSyncStore, type RelayStatus } from '@/state/sync-store';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { checkRelay, syncOverInternet } from '@/sync/internet';
import type { RelayPeerState } from '@/sync/relay';
import { parseRelayAddress } from '@/sync/relay-http';
import { syncWith, unpair } from '@/sync/wifi';

import { setProfileShared, useShareRows } from './Sharing';
import { icons, useAppTheme } from '@/theme';

const DAY_MS = 86_400_000;

type RelayNote = Pick<RelayPeerState, 'heardAt' | 'silent' | 'theirSchema'>;

function readRelayNotes(): Record<string, RelayNote> {
  const out: Record<string, RelayNote> = {};
  for (const row of db.select().from(relayPeers).all()) {
    try {
      const { heardAt, silent, theirSchema } = JSON.parse(row.state) as RelayPeerState;
      out[row.peerId] = { heardAt, silent, theirSchema };
    } catch {
      // unreadable state is rebuilt on the next round
    }
  }
  return out;
}

function hostOf(address: string): string {
  return address.replace(/^[a-z]+:\/\//i, '').split('/')[0] ?? address;
}

/** Icon + word for the server, as last seen. */
function ServerStatus({ status }: { status: RelayStatus }) {
  const theme = useAppTheme();
  const f = useFormatters();
  const relay = useSyncStore((s) => s.relay);
  const ok = status === 'ok';
  const waiting = status === 'checking' || status === 'off';
  const color = ok
    ? theme.colors.success
    : waiting
      ? theme.colors.onSurfaceVariant
      : theme.colors.error;
  const retries =
    status === 'offline' || status === 'full' || status === 'server' || status === 'tooBig';
  const when =
    relay.at == null
      ? null
      : todayLocal(relay.at) === todayLocal()
        ? f.clock(relay.at)
        : `${formatRelativeDate(todayLocal(relay.at))}, ${f.clock(relay.at)}`;
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
        <AppIcon
          name={ok ? icons.internetOk : waiting ? icons.upcoming : icons.internetOff}
          color={color}
        />
        <AppText variant="label-lg" style={{ color, flex: 1 }}>
          {strings.sync.serverStatus[status]}
        </AppText>
      </View>
      {when && status !== 'checking' && status !== 'off' ? (
        <AppText variant="body-md" tone="variant">
          {strings.sync.serverChecked(when)}
          {retries ? ` · ${strings.sync.serverRetry}` : ''}
        </AppText>
      ) : null}
      {ok && relay.expiryDays != null ? (
        <AppText variant="body-md" tone="variant">
          {strings.sync.serverKeeps(Math.round(relay.expiryDays))}
        </AppText>
      ) : null}
    </View>
  );
}

function InfoBox({ title, lines }: { title: string; lines: readonly string[] }) {
  const theme = useAppTheme();
  return (
    <View
      style={{
        gap: theme.spacing.xs,
        paddingVertical: theme.spacing.sm,
        paddingHorizontal: theme.spacing.base,
        borderRadius: theme.radius.md,
        backgroundColor: theme.colors.infoContainer,
      }}>
      <AppText variant="label-md" style={{ color: theme.colors.onInfoContainer }}>
        {title}
      </AppText>
      {lines.map((line) => (
        <AppText key={line} variant="body-md" style={{ color: theme.colors.onInfoContainer }}>
          {`• ${line}`}
        </AppText>
      ))}
    </View>
  );
}

function ServerSheet({ visible, onDismiss }: { visible: boolean; onDismiss: () => void }) {
  const theme = useAppTheme();
  const saved = useSettingsStore((s) => s.settings.relayServer);
  const update = useSettingsStore((s) => s.update);
  const seen = useSyncStore((s) => s.relay.status);
  const status = saved && seen === 'off' ? 'checking' : seen;
  const [draft, setDraft] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [shownFor, setShownFor] = useState(false);
  // Start from the saved address each time the sheet opens.
  if (visible !== shownFor) {
    setShownFor(visible);
    if (visible) {
      setDraft(saved);
      setError(null);
    }
  }

  const save = async () => {
    const parsed = parseRelayAddress(draft, __DEV__);
    if (!parsed.ok) {
      setError(
        parsed.reason === 'https' ? strings.sync.serverNeedsHttps : strings.sync.serverBadFormat,
      );
      return;
    }
    setError(null);
    setDraft(parsed.address);
    await update('relayServerByUser', true);
    await update('relayServer', parsed.address);
    if (!parsed.address) {
      useSyncStore.setState({ relay: { status: 'off', at: null, expiryDays: null } });
      showSnackbar(strings.sync.serverRemoved);
      onDismiss();
      return;
    }
    if ((await checkRelay(parsed.address)) === 'ok') void syncOverInternet({ quiet: true });
  };

  const remove = async () => {
    setDraft('');
    await update('relayServerByUser', true);
    await update('relayServer', '');
    useSyncStore.setState({ relay: { status: 'off', at: null, expiryDays: null } });
    showSnackbar(strings.sync.serverRemoved);
    onDismiss();
  };

  const unchanged = parseRelayAddress(draft, __DEV__);
  const isSaved = unchanged.ok && unchanged.address === saved && saved !== '';
  return (
    <Sheet visible={visible} onDismiss={onDismiss} title={strings.sync.serverTitle}>
      <View style={{ gap: theme.spacing.md }}>
        <AppText variant="body-md" tone="variant">
          {strings.sync.serverIntro}
        </AppText>
        <TextField
          label={strings.sync.serverField}
          value={draft}
          onChangeText={(text) => {
            setDraft(text);
            setError(null);
          }}
          placeholder={strings.sync.serverPlaceholder}
          helper={strings.sync.serverHelper}
          error={error}
          keyboardType="url"
          plain
          onSubmitEditing={() => void save()}
        />
        {saved ? <ServerStatus status={status} /> : null}
        <AppButton
          icon={isSaved ? icons.sync : icons.check}
          label={isSaved ? strings.sync.serverCheck : strings.sync.serverSave}
          disabled={status === 'checking'}
          onPress={() => void save()}
          fullWidth
        />
        {saved ? (
          <AppButton
            variant="text"
            icon={icons.internetOff}
            label={strings.sync.serverRemove}
            onPress={() => void remove()}
            fullWidth
          />
        ) : null}
        <InfoBox title={strings.sync.serverSeesTitle} lines={strings.sync.serverSees} />
      </View>
    </Sheet>
  );
}

/** One switch per profile: is it shared with this phone? */
function PeerShares({ peerId }: { peerId: string }) {
  const profiles = useProfiles();
  const rows = useShareRows().filter((r) => r.peerId === peerId);
  return (
    <View>
      <AppText variant="label-md" tone="variant">
        {strings.sync.sharedProfiles}
      </AppText>
      {profiles.map((p) => {
        const row = rows.find((r) => r.profileId === p.id);
        const stopping = row?.notify === 'unshare' || row?.notify === 'decline';
        const on = !stopping && (row?.state === 'active' || row?.state === 'offer_out');
        return (
          <SwitchRow
            key={p.id}
            title={p.name}
            subtitle={
              row?.state === 'offer_out' && !stopping
                ? strings.share.waitingShort
                : on
                  ? strings.share.on
                  : strings.share.off
            }
            value={on}
            onValueChange={(next) => setProfileShared(p.id, p.name, peerId, next)}
          />
        );
      })}
    </View>
  );
}

export function SyncSettings() {
  const router = useRouter();
  const theme = useAppTheme();
  const f = useFormatters();
  const peers = usePeers();
  const nearby = useSyncStore((s) => s.nearby);
  const syncing = useSyncStore((s) => s.syncing);
  const relayBusy = useSyncStore((s) => s.relayBusy);
  const server = useSettingsStore((s) => s.settings.relayServer);
  const seen = useSyncStore((s) => s.relay.status);
  // Before the first check of this run, the status is still 'off'.
  const relayStatus = server && seen === 'off' ? 'checking' : seen;
  const notes = useDbQuery([relayPeers], readRelayNotes);
  const now = useNow(60 * 60_000);
  const [open, setOpen] = useState<Peer | null>(null);
  const [serverOpen, setServerOpen] = useState(false);
  const [confirmUnpair, setConfirmUnpair] = useState<Peer | null>(null);

  const busy = (p: Peer) => !!syncing[p.deviceId] || !!relayBusy[p.deviceId];

  const lastSynced = (p: Peer) => {
    if (busy(p)) return strings.sync.syncing;
    if (!p.lastSyncAt) return strings.sync.neverSynced;
    const day = todayLocal(p.lastSyncAt);
    const when =
      day === todayLocal()
        ? f.clock(p.lastSyncAt)
        : `${formatRelativeDate(day)}, ${f.clock(p.lastSyncAt)}`;
    return p.lastSyncVia
      ? strings.sync.lastSyncedVia(when, p.lastSyncVia)
      : strings.sync.lastSynced(when);
  };

  // Only for phones that use the server too: silence or a version problem there.
  const relayNote = (p: Peer): string | null => {
    const note = server ? notes[p.deviceId] : undefined;
    if (!note) return null;
    if (note.theirSchema != null) return strings.sync.peerOtherVersion;
    if (note.silent && note.heardAt != null) {
      return strings.sync.peerSilent(Math.floor((now - note.heardAt) / DAY_MS));
    }
    return null;
  };

  const status = (p: Peer) => {
    const note = relayNote(p);
    if (note) return `${note} · ${lastSynced(p)}`;
    if (nearby[p.deviceId] || server) return lastSynced(p);
    return `${strings.sync.notNearby} · ${lastSynced(p)}`;
  };

  const peerIcon = (p: Peer) => {
    if (nearby[p.deviceId]) return { name: icons.sync, color: theme.colors.success };
    if (server && !relayNote(p) && p.lastSyncVia === 'internet') {
      return { name: icons.internet, color: theme.colors.success };
    }
    return { name: icons.missed, color: theme.colors.onSurfaceVariant };
  };

  const serverOk = relayStatus === 'ok' || relayStatus === 'checking';

  return (
    <>
      {peers.map((p) => (
        <ListRow
          key={p.deviceId}
          icon={icons.phone}
          title={p.name}
          subtitle={status(p)}
          trailing={<AppIcon {...peerIcon(p)} />}
          onPress={() => setOpen(p)}
          divider
        />
      ))}
      <ListRow
        icon={icons.qr}
        title={strings.sync.pairPhone}
        subtitle={strings.sync.pairPhoneHint}
        trailing={<AppIcon name={icons.chevronRight} color={theme.colors.onSurfaceVariant} />}
        onPress={() => router.push('/pair')}
        divider
      />
      <ListRow
        icon={icons.internet}
        title={strings.sync.internetTitle}
        subtitle={
          server
            ? `${strings.sync.internetOn(hostOf(server))} · ${strings.sync.serverStatus[relayStatus]}`
            : strings.sync.internetOff
        }
        trailing={
          server ? (
            <AppIcon
              name={serverOk ? icons.internetOk : icons.internetOff}
              color={serverOk ? theme.colors.success : theme.colors.error}
            />
          ) : (
            <AppIcon name={icons.chevronRight} color={theme.colors.onSurfaceVariant} />
          )
        }
        onPress={() => setServerOpen(true)}
      />
      <InfoBox title={strings.sync.limitsTitle} lines={strings.sync.limits} />
      <ServerSheet visible={serverOpen} onDismiss={() => setServerOpen(false)} />

      <Sheet visible={open != null} onDismiss={() => setOpen(null)} title={open?.name}>
        {open ? (
          <View style={{ gap: theme.spacing.md }}>
            <AppText variant="body-lg" tone="variant">
              {status(open)}
            </AppText>
            <PeerShares peerId={open.deviceId} />
            <AppButton
              icon={icons.sync}
              label={strings.sync.syncNow}
              disabled={busy(open)}
              onPress={() => {
                const peer = open;
                setOpen(null);
                void syncWith(peer.deviceId);
              }}
              fullWidth
            />
            <AppButton
              variant="destructive"
              icon={icons.remove}
              label={strings.sync.unpair}
              onPress={() => {
                setConfirmUnpair(open);
                setOpen(null);
              }}
              fullWidth
            />
          </View>
        ) : null}
      </Sheet>
      <ConfirmDialog
        visible={confirmUnpair != null}
        title={confirmUnpair ? strings.sync.unpairTitle(confirmUnpair.name) : ''}
        body={strings.sync.unpairBody}
        confirmLabel={strings.sync.unpair}
        destructive
        onDismiss={() => setConfirmUnpair(null)}
        onConfirm={() => {
          const peer = confirmUnpair;
          setConfirmUnpair(null);
          if (!peer) return;
          void unpair(peer.deviceId).then(() => showSnackbar(strings.sync.unpaired(peer.name)));
        }}
      />
    </>
  );
}

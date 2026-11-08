import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { GroupTitle, ListRow } from '@/components/ListRow';
import { Sheet } from '@/components/Sheet';
import { todayLocal } from '@/domain/dates';
import { usePeers, type Peer } from '@/db/repos/peers';
import { formatRelativeDate, useFormatters } from '@/format';
import { useSyncStore } from '@/state/sync-store';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { syncWith, unpair } from '@/sync/wifi';
import { icons, useAppTheme } from '@/theme';

export function SyncSettings() {
  const router = useRouter();
  const theme = useAppTheme();
  const f = useFormatters();
  const peers = usePeers();
  const nearby = useSyncStore((s) => s.nearby);
  const syncing = useSyncStore((s) => s.syncing);
  const [open, setOpen] = useState<Peer | null>(null);
  const [confirmUnpair, setConfirmUnpair] = useState<Peer | null>(null);

  const lastSynced = (p: Peer) => {
    if (syncing[p.deviceId]) return strings.sync.syncing;
    if (!p.lastSyncAt) return strings.sync.neverSynced;
    const day = todayLocal(p.lastSyncAt);
    const when =
      day === todayLocal()
        ? f.clock(p.lastSyncAt)
        : `${formatRelativeDate(day)}, ${f.clock(p.lastSyncAt)}`;
    return strings.sync.lastSynced(when);
  };

  const status = (p: Peer) =>
    nearby[p.deviceId] ? lastSynced(p) : `${strings.sync.notNearby} · ${lastSynced(p)}`;

  return (
    <>
      <GroupTitle>{strings.sync.group}</GroupTitle>
      {peers.map((p) => (
        <ListRow
          key={p.deviceId}
          icon={icons.phone}
          title={p.name}
          subtitle={status(p)}
          trailing={
            <AppIcon
              name={nearby[p.deviceId] ? icons.sync : icons.missed}
              color={nearby[p.deviceId] ? theme.colors.success : theme.colors.onSurfaceVariant}
            />
          }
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
      />
      <View
        style={{
          gap: theme.spacing.xs,
          paddingVertical: theme.spacing.sm,
          paddingHorizontal: theme.spacing.base,
          borderRadius: theme.radius.md,
          backgroundColor: theme.colors.infoContainer,
        }}>
        <AppText variant="label-md" style={{ color: theme.colors.onInfoContainer }}>
          {strings.sync.limitsTitle}
        </AppText>
        {strings.sync.limits.map((line) => (
          <AppText key={line} variant="body-md" style={{ color: theme.colors.onInfoContainer }}>
            {`• ${line}`}
          </AppText>
        ))}
      </View>

      <Sheet visible={open != null} onDismiss={() => setOpen(null)} title={open?.name}>
        {open ? (
          <View style={{ gap: theme.spacing.md }}>
            <AppText variant="body-lg" tone="variant">
              {status(open)}
            </AppText>
            <AppButton
              icon={icons.sync}
              label={strings.sync.syncNow}
              disabled={!!syncing[open.deviceId]}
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

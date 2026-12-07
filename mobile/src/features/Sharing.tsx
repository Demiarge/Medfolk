import { View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppText } from '@/components/AppText';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { FormSection, SwitchRow } from '@/components/Fields';
import { useDbQuery } from '@/db/live';
import { useProfiles } from '@/db/queries';
import { listPeers, usePeers } from '@/db/repos/peers';
import { profileShares } from '@/db/schema';
import { useSyncStore } from '@/state/sync-store';
import { strings } from '@/strings';
import { answerOffer, settleUnshared, shareLocal, stopLocal, type ShareRow } from '@/sync/sharing';
import { readShares, removeProfileLocally, saveShareChange } from '@/sync/sqlite-store';
import { requestSync } from '@/sync/wifi';
import { icons, useAppTheme } from '@/theme';

export function useShareRows(): ShareRow[] {
  return useDbQuery([profileShares], () => readShares());
}

/** The paired phone this profile came from, if it was shared with this phone. */
export function useSharedBy(profileId: string): string | null {
  const rows = useShareRows();
  const peers = usePeers();
  const row = rows.find(
    (r) => r.profileId === profileId && r.direction === 'in' && r.state === 'active',
  );
  return row ? (peers.find((p) => p.deviceId === row.peerId)?.name ?? null) : null;
}

/** profile id -> name of the paired phone it was received from. */
export function useReceivedFrom(): Map<string, string> {
  const rows = useShareRows();
  const peers = usePeers();
  const out = new Map<string, string>();
  for (const r of rows) {
    if (r.direction !== 'in' || r.state !== 'active') continue;
    const phone = peers.find((p) => p.deviceId === r.peerId)?.name;
    if (phone) out.set(r.profileId, phone);
  }
  return out;
}

/** Names of phones a profile is actively shared with (for the delete warning). */
export function sharedWithNames(profileId: string): string[] {
  const peers = listPeers();
  return readShares()
    .filter((r) => r.profileId === profileId && r.state === 'active' && r.notify !== 'unshare')
    .map((r) => peers.find((p) => p.deviceId === r.peerId)?.name ?? '')
    .filter(Boolean);
}

export function setProfileShared(profileId: string, name: string, peerId: string, on: boolean) {
  const current = readShares(peerId).find((r) => r.profileId === profileId);
  saveShareChange(
    on ? shareLocal(current, profileId, peerId, name, Date.now()) : stopLocal(current),
  );
  requestSync(peerId);
}

/** "Share this profile" on the profile screen: one switch per paired phone. */
export function ShareSection({ profileId, name }: { profileId: string; name: string }) {
  const theme = useAppTheme();
  const peers = usePeers();
  const rows = useShareRows().filter((r) => r.profileId === profileId);

  return (
    <FormSection title={strings.share.group}>
      <AppText variant="body-md" tone="variant">
        {strings.share.hint}
      </AppText>
      {peers.length === 0 ? (
        <AppText variant="body-md" tone="variant">
          {strings.share.noPeers}
        </AppText>
      ) : null}
      {peers.map((peer) => {
        const row = rows.find((r) => r.peerId === peer.deviceId);
        const stopping = row?.notify === 'unshare' || row?.notify === 'decline';
        if (row?.state === 'offer_in' && !stopping) {
          return (
            <View key={peer.deviceId} style={{ gap: theme.spacing.sm }}>
              <AppText variant="label-lg">{peer.name}</AppText>
              <AppText variant="body-md" tone="variant">
                {strings.share.offeredToYou}
              </AppText>
              <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
                <AppButton label={strings.share.accept} onPress={() => answerShare(row, true)} />
                <AppButton
                  variant="secondary"
                  label={strings.share.decline}
                  onPress={() => answerShare(row, false)}
                />
              </View>
            </View>
          );
        }
        const on = !stopping && (row?.state === 'active' || row?.state === 'offer_out');
        const subtitle =
          row?.state === 'offer_out' && !stopping
            ? strings.share.waiting(peer.name)
            : on
              ? strings.share.on
              : strings.share.off;
        return (
          <SwitchRow
            key={peer.deviceId}
            icon={icons.phone}
            title={peer.name}
            subtitle={subtitle}
            value={on}
            onValueChange={(next) => setProfileShared(profileId, name, peer.deviceId, next)}
          />
        );
      })}
      {peers.length > 0 ? (
        <AppText variant="body-md" tone="variant">
          {strings.share.stopNote}
        </AppText>
      ) : null}
    </FormSection>
  );
}

function answerShare(row: ShareRow, accept: boolean) {
  saveShareChange(answerOffer(row, accept, Date.now()));
  requestSync(row.peerId);
}

const isPrompt = (r: ShareRow) =>
  (r.state === 'offer_in' && r.notify == null) || r.state === 'unshared_in';

/** Whether SharePrompts is showing something; other prompts wait for it. */
export const hasSharePrompt = (rows: readonly ShareRow[]) => rows.some(isPrompt);

/** Offers and unshares from other phones, asked one at a time anywhere in the app. */
export function SharePrompts() {
  const rows = useShareRows();
  const peers = usePeers();
  const prompt = rows.find(isPrompt);
  const phone = prompt ? (peers.find((p) => p.deviceId === prompt.peerId)?.name ?? '') : '';

  if (prompt?.state === 'offer_in') {
    return (
      <ConfirmDialog
        visible
        cancelable={false}
        title={strings.share.offerTitle(phone, prompt.profileName)}
        body={strings.share.offerBody}
        confirmLabel={strings.share.accept}
        cancelLabel={strings.share.decline}
        onConfirm={() => answerShare(prompt, true)}
        onDismiss={() => answerShare(prompt, false)}
      />
    );
  }
  if (prompt?.state === 'unshared_in') {
    return (
      <ConfirmDialog
        visible
        cancelable={false}
        title={strings.share.unsharedTitle(prompt.profileName)}
        body={strings.share.unsharedBody}
        confirmLabel={strings.share.remove}
        cancelLabel={strings.share.keep}
        destructive
        onConfirm={() => {
          saveShareChange(settleUnshared(prompt));
          removeProfileLocally(prompt.profileId);
        }}
        onDismiss={() => saveShareChange(settleUnshared(prompt))}
      />
    );
  }
  return null;
}

/** Before showing or scanning a code: which of this phone's profiles to share. */
export function PairProfileChooser({ onNext }: { onNext: () => void }) {
  const theme = useAppTheme();
  const profiles = useProfiles();
  const chosen = useSyncStore((s) => s.pairShare);
  const toggle = (id: string, name: string, on: boolean) =>
    useSyncStore.setState({
      pairShare: on ? [...chosen, { id, name }] : chosen.filter((p) => p.id !== id),
    });
  return (
    <View style={{ gap: theme.spacing.md }}>
      <AppText variant="headline-md" accessibilityRole="header">
        {strings.sync.chooseTitle}
      </AppText>
      <AppText variant="body-md" tone="variant">
        {strings.sync.chooseHint}
      </AppText>
      <View>
        {profiles.map((p) => (
          <SwitchRow
            key={p.id}
            title={p.name}
            value={chosen.some((c) => c.id === p.id)}
            onValueChange={(on) => toggle(p.id, p.name, on)}
          />
        ))}
      </View>
      <AppButton label={strings.sync.chooseNext} onPress={onNext} fullWidth />
    </View>
  );
}

/** "Sharing: Father · Change" once the list is chosen. */
export function PairChoiceSummary({ onChange }: { onChange: () => void }) {
  const theme = useAppTheme();
  const chosen = useSyncStore((s) => s.pairShare);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
      <AppText variant="body-lg" style={{ flex: 1 }}>
        {chosen.length
          ? strings.sync.chosenSome(chosen.map((p) => p.name).join(', '))
          : strings.sync.chosenNone}
      </AppText>
      <AppButton variant="text" label={strings.sync.change} onPress={onChange} />
    </View>
  );
}

import { useState } from 'react';
import { View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { FormSection } from '@/components/Fields';
import { ListRow } from '@/components/ListRow';
import { Sheet } from '@/components/Sheet';
import { addDays, todayLocal, type LocalDate } from '@/domain/dates';
import { useProfiles } from '@/db/queries';
import { answerRemoval, requestRemoval, useHolders, type Holders } from '@/db/repos/holders';
import { usePeers, type Peer } from '@/db/repos/peers';
import { formatRelativeDate, formatShortDate, useFormatters } from '@/format';
import { useNow } from '@/hooks/use-now';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { myRequests, phonesToAsk, requestsForMe, type Holder } from '@/sync/holders';
import { isActive } from '@/sync/sharing';
import { icons, useAppTheme, type IconName } from '@/theme';

import { hasSharePrompt, setProfileShared, useShareRows } from './Sharing';

/** One profile a phone has, as shown in its sheet. */
type Entry = { profileId: string; profileName: string; holder: Holder };
type Target = { deviceId: string; name: string; entries: Entry[] };

/** "Last synced 19:14 · Wi-Fi" for a paired phone. */
export function useLastSynced(): (peer: Peer) => string {
  const f = useFormatters();
  return (p) => {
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
}

function syncedDay(date: LocalDate | null, today: LocalDate): string | null {
  if (!date) return null;
  if (date === today) return strings.holders.syncedToday;
  if (date === addDays(today, -1)) return strings.holders.syncedYesterday;
  return strings.holders.syncedOn(formatShortDate(date));
}

/** Names of every phone this phone knows of: paired ones and holders of its profiles. */
function phoneNames(holders: Holders, peers: readonly Peer[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const list of holders.byProfile.values()) for (const h of list) out.set(h.deviceId, h.name);
  for (const p of peers) out.set(p.deviceId, p.name);
  return out;
}

/** "Through Mother's phone · Last synced today" */
function indirectLine(holder: Holder, nameOf: (id: string) => string, today: LocalDate) {
  return [strings.holders.through(holder.through.map(nameOf)), syncedDay(holder.syncedOn, today)]
    .filter(Boolean)
    .join(' · ');
}

function Line({ icon, text, color }: { icon: IconName; text: string; color?: string }) {
  const theme = useAppTheme();
  const tint = color ?? theme.colors.onSurfaceVariant;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
      <AppIcon name={icon} color={tint} />
      <AppText variant="body-md" style={{ color: tint, flex: 1 }}>
        {text}
      </AppText>
    </View>
  );
}

/**
 * A phone's details and what this phone can do about it: stop sharing (paired phones)
 * or ask the phones that share with it (all others). The confirm dialogs are opened by
 * the caller after the sheet closes, since a dialog and a snackbar can't sit on a sheet.
 */
function HolderSheet({
  target,
  holders,
  peers,
  onDismiss,
  onStop,
  onRequest,
}: {
  target: Target | null;
  holders: Holders;
  peers: readonly Peer[];
  onDismiss: () => void;
  onStop: (target: Target) => void;
  onRequest: (target: Target) => void;
}) {
  const theme = useAppTheme();
  const today = todayLocal(useNow());
  const lastSynced = useLastSynced();
  const names = phoneNames(holders, peers);
  const nameOf = (id: string) => names.get(id) ?? '';
  const direct = target?.entries[0]?.holder.direct ?? false;
  const peer = target ? peers.find((p) => p.deviceId === target.deviceId) : undefined;
  const canAsk = target?.entries.some(
    (e) => phonesToAsk(holders.me, e.profileId, e.holder, holders.requests).length > 0,
  );
  const reachable = target?.entries.some((e) => e.holder.askable.length > 0);

  return (
    <Sheet visible={target != null} onDismiss={onDismiss} title={target?.name}>
      {target && direct ? (
        <View style={{ gap: theme.spacing.md }}>
          <Line icon={icons.phone} text={strings.holders.paired} />
          {peer ? (
            <AppText variant="body-lg" tone="variant">
              {lastSynced(peer)}
            </AppText>
          ) : null}
          <AppButton
            variant="destructive"
            icon={icons.remove}
            label={strings.holders.stopSharing}
            onPress={() => onStop(target)}
            fullWidth
          />
        </View>
      ) : null}
      {target && !direct ? (
        <View style={{ gap: theme.spacing.md }}>
          {target.entries.map((e) => {
            const synced = syncedDay(e.holder.syncedOn, today);
            return (
              <View key={e.profileId} style={{ gap: theme.spacing.xs }}>
                {target.entries.length > 1 ? (
                  <AppText variant="label-lg">{e.profileName}</AppText>
                ) : null}
                <Line
                  icon={icons.throughPhone}
                  text={strings.holders.through(e.holder.through.map(nameOf))}
                />
                {synced ? <Line icon={icons.upcoming} text={synced} /> : null}
                {myRequests(holders.me, e.profileId, e.holder.deviceId, holders.requests).map(
                  (r) => (
                    <Line
                      key={r.askedId}
                      icon={
                        r.answer == null
                          ? icons.upcoming
                          : r.answer === 'removed'
                            ? icons.check
                            : icons.remove
                      }
                      color={r.answer === 'removed' ? theme.colors.success : undefined}
                      text={
                        r.answer == null
                          ? strings.holders.waiting(nameOf(r.askedId))
                          : r.answer === 'removed'
                            ? strings.holders.removed(nameOf(r.askedId))
                            : strings.holders.kept(nameOf(r.askedId))
                      }
                    />
                  ),
                )}
              </View>
            );
          })}
          <AppText variant="body-md" tone="variant">
            {reachable ? strings.holders.viewOnly : strings.holders.noOneToAsk}
          </AppText>
          {canAsk ? (
            <AppButton
              variant="secondary"
              icon={icons.requestRemoval}
              label={strings.holders.requestRemoval}
              onPress={() => onRequest(target)}
              fullWidth
            />
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}

/** The sheet plus its two confirm dialogs, for a list of phones. */
function useHolderSheet(holders: Holders, peers: readonly Peer[]) {
  const [open, setOpen] = useState<string | null>(null);
  const [stopping, setStopping] = useState<Target | null>(null);
  const [asking, setAsking] = useState<Target | null>(null);
  const names = phoneNames(holders, peers);

  const asked = (t: Target) => [
    ...new Set(
      t.entries.flatMap((e) =>
        phonesToAsk(holders.me, e.profileId, e.holder, holders.requests).map(
          (id) => names.get(id) ?? '',
        ),
      ),
    ),
  ];

  const render = (targets: readonly Target[]) => {
    const target = targets.find((t) => t.deviceId === open) ?? null;
    const stopEntry = stopping?.entries[0];
    return (
      <>
        <HolderSheet
          target={target}
          holders={holders}
          peers={peers}
          onDismiss={() => setOpen(null)}
          onStop={(t) => {
            setOpen(null);
            setStopping(t);
          }}
          onRequest={(t) => {
            setOpen(null);
            setAsking(t);
          }}
        />
        <ConfirmDialog
          visible={stopping != null}
          title={
            stopping && stopEntry
              ? strings.holders.stopTitle(stopEntry.profileName, stopping.name)
              : ''
          }
          body={strings.holders.stopBody}
          confirmLabel={strings.holders.stopSharing}
          destructive
          onDismiss={() => setStopping(null)}
          onConfirm={() => {
            setStopping(null);
            if (stopping && stopEntry) {
              setProfileShared(
                stopEntry.profileId,
                stopEntry.profileName,
                stopping.deviceId,
                false,
              );
            }
          }}
        />
        <ConfirmDialog
          visible={asking != null}
          title={
            asking
              ? strings.holders.requestTitle(
                  asked(asking),
                  asking.entries.map((e) => e.profileName),
                  asking.name,
                )
              : ''
          }
          body={asking ? strings.holders.requestBody(asking.name) : ''}
          confirmLabel={strings.holders.requestRemoval}
          onDismiss={() => setAsking(null)}
          onConfirm={() => {
            const t = asking;
            setAsking(null);
            if (!t) return;
            for (const e of t.entries) requestRemoval(e.profileId, e.holder);
            showSnackbar(strings.holders.requested);
          }}
        />
      </>
    );
  };
  return { open: setOpen, render };
}

/** Profile page → Phones with this profile. */
export function PhonesPart({ profileId, profileName }: { profileId: string; profileName: string }) {
  const theme = useAppTheme();
  const holders = useHolders();
  const peers = usePeers();
  const today = todayLocal(useNow());
  const lastSynced = useLastSynced();
  const sheet = useHolderSheet(holders, peers);
  const list = holders.byProfile.get(profileId) ?? [];
  const names = phoneNames(holders, peers);
  const nameOf = (id: string) => names.get(id) ?? '';
  const targets: Target[] = list.map((h) => ({
    deviceId: h.deviceId,
    name: h.name,
    entries: [{ profileId, profileName, holder: h }],
  }));

  return (
    <>
      <AppText variant="body-md" tone="variant" style={{ marginBottom: theme.spacing.sm }}>
        {list.length ? strings.holders.intro : strings.holders.none}
      </AppText>
      {list.map((h) => {
        const peer = h.direct ? peers.find((p) => p.deviceId === h.deviceId) : undefined;
        return (
          <ListRow
            key={h.deviceId}
            icon={h.direct ? icons.phone : icons.throughPhone}
            title={h.name}
            subtitle={
              h.direct
                ? [strings.holders.paired, peer ? lastSynced(peer) : null]
                    .filter(Boolean)
                    .join(' · ')
                : indirectLine(h, nameOf, today)
            }
            trailing={<AppIcon name={icons.chevronRight} color={theme.colors.onSurfaceVariant} />}
            onPress={() => sheet.open(h.deviceId)}
            divider
          />
        );
      })}
      {sheet.render(targets)}
    </>
  );
}

/** Profile page line: who else has it. */
export function useHolderSummary(profileId: string): string {
  const list = useHolders().byProfile.get(profileId) ?? [];
  return list.length ? strings.holders.names(list.map((h) => h.name)) : strings.holders.onlyHere;
}

/** Settings → Sync: phones that have some of this phone's profiles without being paired. */
export function OtherPhones() {
  const theme = useAppTheme();
  const holders = useHolders();
  const profiles = useProfiles();
  const peers = usePeers();
  const today = todayLocal(useNow());
  const sheet = useHolderSheet(holders, peers);
  const names = phoneNames(holders, peers);
  const nameOf = (id: string) => names.get(id) ?? '';

  const paired = new Set(peers.map((p) => p.deviceId));
  const byPhone = new Map<string, Target>();
  for (const p of profiles) {
    for (const h of holders.byProfile.get(p.id) ?? []) {
      if (h.direct || paired.has(h.deviceId)) continue;
      const target = byPhone.get(h.deviceId) ?? { deviceId: h.deviceId, name: h.name, entries: [] };
      target.entries.push({ profileId: p.id, profileName: p.name, holder: h });
      byPhone.set(h.deviceId, target);
    }
  }
  const targets = [...byPhone.values()];
  if (!targets.length) return null;

  return (
    <FormSection title={strings.holders.otherGroup}>
      <AppText variant="body-md" tone="variant">
        {strings.holders.otherHint}
      </AppText>
      <View>
        {targets.map((t) => {
          const through = [...new Set(t.entries.flatMap((e) => e.holder.through))];
          const latest = t.entries
            .map((e) => e.holder.syncedOn)
            .filter((d): d is LocalDate => d != null)
            .sort()
            .pop();
          return (
            <ListRow
              key={t.deviceId}
              icon={icons.throughPhone}
              title={t.name}
              subtitle={[
                strings.holders.names(t.entries.map((e) => e.profileName)),
                strings.holders.through(through.map(nameOf)),
                syncedDay(latest ?? null, today),
              ]
                .filter(Boolean)
                .join(' · ')}
              trailing={<AppIcon name={icons.chevronRight} color={theme.colors.onSurfaceVariant} />}
              onPress={() => sheet.open(t.deviceId)}
              divider
            />
          );
        })}
      </View>
      {sheet.render(targets)}
    </FormSection>
  );
}

/** For a paired phone's profile switch that is off: the phone may still get it another way. */
export function useIndirectThrough(): (profileId: string, deviceId: string) => string[] | null {
  const holders = useHolders();
  const peers = usePeers();
  const names = phoneNames(holders, peers);
  return (profileId, deviceId) => {
    const h = holders.byProfile.get(profileId)?.find((x) => x.deviceId === deviceId);
    return h && !h.direct ? h.through.map((id) => names.get(id) ?? '') : null;
  };
}

/** "Please stop sharing X with Y", asked of this phone; one at a time, after share prompts. */
export function RemovalPrompt() {
  const holders = useHolders();
  const shares = useShareRows();
  const profiles = useProfiles();
  const peers = usePeers();
  if (hasSharePrompt(shares)) return null;
  const live = new Map(profiles.map((p) => [p.id, p]));
  const sharing = (profileId: string, peerId: string) =>
    shares.some((s) => s.profileId === profileId && s.peerId === peerId && isActive(s));
  const { prompt } = requestsForMe(
    holders.me,
    holders.requests.filter((r) => live.has(r.profileId)),
    sharing,
  );
  const profile = prompt ? live.get(prompt.profileId) : undefined;
  if (!prompt || !profile) return null;
  const phone = peers.find((p) => p.deviceId === prompt.targetId)?.name ?? '';

  return (
    <ConfirmDialog
      visible
      cancelable={false}
      title={strings.holders.askTitle(profile.name, phone)}
      body={strings.holders.askBody(prompt.byName, phone)}
      confirmLabel={strings.holders.stopSharing}
      cancelLabel={strings.holders.keepSharing}
      destructive
      onConfirm={() => {
        answerRemoval(prompt, 'removed');
        setProfileShared(profile.id, profile.name, prompt.targetId, false);
      }}
      onDismiss={() => answerRemoval(prompt, 'kept')}
    />
  );
}

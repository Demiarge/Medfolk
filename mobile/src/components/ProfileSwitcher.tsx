import { useRouter } from 'expo-router';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useMedicines, useProfiles, type Profile } from '@/db/queries';
import { useReceivedFrom } from '@/features/Sharing';
import { useSettingsStore } from '@/state/settings-store';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

import { AppIcon } from './AppIcon';
import { AppText } from './AppText';
import { Avatar } from './Avatar';
import { ChipRow, FilterChip } from './Chips';
import { IconButton } from './IconButton';
import { Sheet } from './Sheet';

/** The active profile, or null for "All profiles". Falls back to all if it was deleted. */
export function useProfileFilter(): { profile: Profile | null; profiles: Profile[] } {
  const profiles = useProfiles();
  const filter = useSettingsStore((s) => s.settings.profileFilter);
  const profile = profiles.find((p) => p.id === filter) ?? null;
  return { profile, profiles };
}

export function setProfileFilter(value: string) {
  void useSettingsStore.getState().update('profileFilter', value);
}

function SheetRow({
  selected,
  onPress,
  onLongPress,
  leading,
  title,
  subtitle,
  trailing,
}: {
  selected?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  leading: ReactNode;
  title: string;
  subtitle?: string;
  trailing?: ReactNode;
}) {
  const theme = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      android_ripple={{ color: theme.colors.ripple }}
      style={[
        styles.row,
        {
          minHeight: subtitle ? theme.sizes.listRowWithSubtitle : theme.sizes.listRow,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.sm,
          gap: theme.spacing.base,
          borderRadius: theme.radius.md,
          backgroundColor: selected ? theme.colors.surfacePressed : 'transparent',
        },
      ]}>
      {leading}
      <View style={styles.flex}>
        <AppText variant="body-lg" style={theme.typography['label-lg']}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="body-sm" tone="variant">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {trailing}
      {selected ? <AppIcon name={icons.check} /> : null}
    </Pressable>
  );
}

function CircleIcon({ icon }: { icon: ComponentProps<typeof AppIcon>['name'] }) {
  const theme = useAppTheme();
  return (
    <View
      style={[
        styles.center,
        {
          width: theme.sizes.avatarList,
          height: theme.sizes.avatarList,
          borderRadius: theme.radius.full,
          backgroundColor: theme.colors.surfacePressed,
        },
      ]}>
      <AppIcon name={icon} />
    </View>
  );
}

export function ProfileSheet({ visible, onDismiss }: { visible: boolean; onDismiss: () => void }) {
  const router = useRouter();
  const { profile, profiles } = useProfileFilter();
  const medicines = useMedicines();
  const count = (id: string) => medicines.filter((m) => m.profileId === id).length;
  const from = useReceivedFrom();

  const choose = (value: string) => {
    setProfileFilter(value);
    onDismiss();
  };
  const open = (id?: string) => {
    onDismiss();
    if (id) {
      setProfileFilter(id);
      router.navigate('/people');
    } else router.push('/profile/new');
  };

  return (
    <Sheet visible={visible} onDismiss={onDismiss} title={strings.profiles.switcherTitle}>
      <View>
        <SheetRow
          selected={profile == null}
          onPress={() => choose('all')}
          leading={<CircleIcon icon={icons.profiles} />}
          title={strings.profiles.all}
        />
        {profiles.map((p) => (
          <SheetRow
            key={p.id}
            selected={profile?.id === p.id}
            onPress={() => choose(p.id)}
            onLongPress={() => open(p.id)}
            leading={<Avatar name={p.name} avatar={p.avatar} size="list" />}
            title={p.name}
            subtitle={[
              strings.profiles.medicineCount(count(p.id)),
              from.has(p.id) ? strings.share.fromPhone(from.get(p.id)!) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
            trailing={
              <IconButton
                icon={icons.tabProfileInactive}
                accessibilityLabel={`${strings.profiles.manage}, ${p.name}`}
                onPress={() => open(p.id)}
              />
            }
          />
        ))}
        <SheetRow
          onPress={() => open()}
          leading={<CircleIcon icon={icons.add} />}
          title={strings.profiles.add}
        />
        <SheetRow
          onPress={() => {
            onDismiss();
            router.push('/spending');
          }}
          leading={<CircleIcon icon={icons.spending} />}
          title={strings.profiles.spending}
          subtitle={strings.profiles.spendingHint}
        />
      </View>
    </Sheet>
  );
}

/** "All profiles" plus one chip per profile; changes the same choice as the switcher. */
export function ProfileChips() {
  const { profile, profiles } = useProfileFilter();
  if (profiles.length < 2) return null;
  return (
    <ChipRow>
      <FilterChip
        label={strings.profiles.all}
        selected={!profile}
        onPress={() => setProfileFilter('all')}
      />
      {profiles.map((p) => (
        <FilterChip
          key={p.id}
          label={p.name}
          avatar={p.avatar}
          selected={profile?.id === p.id}
          onPress={() => setProfileFilter(p.id)}
        />
      ))}
    </ChipRow>
  );
}

/** App bar control: avatar, name and a chevron, opening the profile sheet. */
export function ProfileSwitcher() {
  const theme = useAppTheme();
  const { profile } = useProfileFilter();
  const [open, setOpen] = useState(false);
  const name = profile?.name ?? strings.profiles.all;
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={strings.a11y.switchProfile(name)}
        android_ripple={{ color: theme.colors.ripple, borderless: false }}
        style={[
          styles.row,
          {
            minHeight: theme.sizes.touchTarget,
            paddingHorizontal: theme.spacing.sm,
            gap: theme.spacing.sm,
            borderRadius: theme.radius.sm,
          },
        ]}>
        {profile ? (
          <Avatar name={profile.name} avatar={profile.avatar} size="appBar" />
        ) : (
          <AppIcon name={icons.profiles} />
        )}
        <AppText variant="label-md" numberOfLines={1} style={styles.shrink}>
          {name}
        </AppText>
        <AppIcon name={icons.chevronDown} />
      </Pressable>
      <ProfileSheet visible={open} onDismiss={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  center: { alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
});

import { useRouter } from 'expo-router';

import { AppIcon } from '@/components/AppIcon';
import { Avatar } from '@/components/Avatar';
import { EmptyState } from '@/components/EmptyState';
import { ListRow } from '@/components/ListRow';
import { setProfileFilter, useProfileFilter } from '@/components/ProfileSwitcher';
import { Screen } from '@/components/Screen';
import { useMedicines } from '@/db/queries';
import { ProfileDetails } from '@/features/ProfileDetails';
import { useReceivedFrom } from '@/features/Sharing';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

/** The profile chosen at the top left, or the list of profiles when "All profiles" is chosen. */
export default function ProfileTab() {
  const router = useRouter();
  const theme = useAppTheme();
  const { profile, profiles } = useProfileFilter();
  const medicines = useMedicines();
  const from = useReceivedFrom();

  if (profile) {
    return (
      <Screen showProfile showSettings>
        <ProfileDetails id={profile.id} />
      </Screen>
    );
  }

  return (
    <Screen title={strings.tabs.profile} showProfile showSettings>
      {profiles.length === 0 ? (
        <EmptyState icon={icons.profiles} title={strings.profiles.noneTitle} hint="" />
      ) : null}
      {profiles.map((p) => (
        <ListRow
          key={p.id}
          leading={<Avatar name={p.name} avatar={p.avatar} size="list" />}
          title={p.name}
          subtitle={[
            strings.profiles.medicineCount(medicines.filter((m) => m.profileId === p.id).length),
            from.has(p.id) ? strings.share.fromPhone(from.get(p.id)!) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
          trailing={<AppIcon name={icons.chevronRight} color={theme.colors.onSurfaceVariant} />}
          onPress={() => setProfileFilter(p.id)}
          divider
        />
      ))}
      <ListRow
        icon={icons.add}
        title={strings.profiles.add}
        onPress={() => router.push('/profile/new')}
      />
    </Screen>
  );
}

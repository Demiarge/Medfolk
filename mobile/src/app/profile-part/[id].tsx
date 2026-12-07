import { useLocalSearchParams, useRouter } from 'expo-router';

import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { useProfiles } from '@/db/queries';
import type { ProfilePart } from '@/features/ProfileDetails';
import { PhonesPart } from '@/features/Holders';
import { ClinicsPart, DoctorsPart, ProfileSettingsPart, VisitsPart } from '@/features/ProfileParts';
import { PrescriptionsSection } from '@/features/Prescriptions';
import { strings } from '@/strings';
import { icons } from '@/theme';

/** One topic of a profile on its own page (visits, doctors, clinics, prescriptions, phones, settings). */
export default function ProfilePartScreen() {
  const router = useRouter();
  const { id, part } = useLocalSearchParams<{ id: string; part: ProfilePart }>();
  const profile = useProfiles().find((p) => p.id === id);

  if (!profile) {
    return (
      <Screen back padBottomInset>
        <EmptyState icon={icons.profiles} title={strings.profiles.notFound} hint="" />
      </Screen>
    );
  }

  const titles: Record<ProfilePart, string> = {
    visits: strings.care.appointments,
    doctors: strings.care.doctors,
    clinics: strings.clinics.group,
    prescriptions: strings.prescriptions.group,
    phones: strings.holders.title,
    settings: strings.profiles.settingsTitle(profile.name),
  };

  return (
    <Screen
      title={titles[part]}
      subtitle={part === 'settings' ? undefined : profile.name}
      back
      padBottomInset>
      {part === 'visits' ? <VisitsPart profileId={id} /> : null}
      {part === 'doctors' ? <DoctorsPart profileId={id} /> : null}
      {part === 'clinics' ? <ClinicsPart profileId={id} /> : null}
      {part === 'prescriptions' ? <PrescriptionsSection profileId={id} /> : null}
      {part === 'phones' ? <PhonesPart profileId={id} profileName={profile.name} /> : null}
      {part === 'settings' ? (
        <ProfileSettingsPart profile={profile} onDeleted={() => router.dismissAll()} />
      ) : null}
    </Screen>
  );
}

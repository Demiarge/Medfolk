import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { Card } from '@/components/Card';
import { EmptyState } from '@/components/EmptyState';
import { ListRow } from '@/components/ListRow';
import { setProfileFilter } from '@/components/ProfileSwitcher';
import { Sheet } from '@/components/Sheet';
import { TextField } from '@/components/TextField';
import { todayLocal } from '@/domain/dates';
import { useMedicines, useProfiles } from '@/db/queries';
import {
  useAppointments,
  useClinics,
  useDoctors,
  useEmergency,
  usePrescriptions,
} from '@/db/repos/care';
import { setLocalAvatar, updateProfile } from '@/db/repos/profiles';
import { AvatarPicker } from '@/features/AvatarPicker';
import { dial } from '@/features/CareForms';
import { useHolderSummary } from '@/features/Holders';
import { deleteLocalFile, saveLocalAvatar } from '@/features/photos';
import { useVisitWhen } from '@/features/Prescriptions';
import { makeDoctorReport } from '@/features/report';
import { useSharedBy } from '@/features/Sharing';
import { useNow } from '@/hooks/use-now';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { icons, useAppTheme, type IconName } from '@/theme';

export type ProfilePart =
  'visits' | 'doctors' | 'clinics' | 'prescriptions' | 'phones' | 'settings';

function RenameSheet({
  name,
  onSave,
  onDismiss,
}: {
  name: string;
  onSave: (name: string) => void;
  onDismiss: () => void;
}) {
  const [value, setValue] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    if (!value.trim()) {
      setError(strings.profiles.nameRequired);
      return;
    }
    onSave(value);
    onDismiss();
  };
  return (
    <Sheet
      visible
      onDismiss={onDismiss}
      title={strings.profiles.rename}
      footer={<AppButton label={strings.common.save} onPress={save} fullWidth />}>
      <TextField
        label={strings.profiles.name}
        value={value}
        onChangeText={setValue}
        error={error}
        autoFocus
      />
    </Sheet>
  );
}

/** One profile at a glance, with a line per topic that opens its own page. */
export function ProfileDetails({ id }: { id: string }) {
  const router = useRouter();
  const theme = useAppTheme();
  const profile = useProfiles().find((p) => p.id === id);
  const medicines = useMedicines().filter((m) => m.profileId === id);
  const [renaming, setRenaming] = useState(false);
  const [picking, setPicking] = useState(false);
  const [making, setMaking] = useState(false);
  const sharedBy = useSharedBy(id);
  const today = todayLocal(useNow());
  const doctors = useDoctors(id);
  const upcoming = useAppointments(id)
    .filter((a) => !a.doneAt && a.visitDate >= today)
    .sort((a, b) => a.startsAt - b.startsAt);
  const clinics = useClinics(id);
  const prescriptions = usePrescriptions(id).filter((p) => p.status === 'active');
  const visitWhen = useVisitWhen();
  const emergency = useEmergency(id);
  const phones = useHolderSummary(id);

  if (!profile) {
    return <EmptyState icon={icons.profiles} title={strings.profiles.notFound} hint="" />;
  }

  const next = upcoming[0];
  const nextDoctor = next ? doctors.find((d) => d.id === next.doctorId) : undefined;
  const medical = [
    emergency?.bloodGroup,
    emergency?.allergies ? `${strings.care.allergies}: ${emergency.allergies}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const showCard = Boolean(medical || next || emergency?.contactPhone);

  const openPart = (part: ProfilePart) =>
    router.push({ pathname: '/profile-part/[id]', params: { id, part } });

  const openReport = () => {
    if (making) return;
    setMaking(true);
    makeDoctorReport(id)
      .then((report) => {
        if (report) {
          router.push({ pathname: '/pdf', params: { file: report.uri, title: report.title } });
        }
      })
      .catch(() => showSnackbar(strings.report.failed))
      .finally(() => setMaking(false));
  };

  const line = (icon: IconName, title: string, subtitle: string, onPress: () => void) => (
    <ListRow
      key={title}
      icon={icon}
      title={title}
      subtitle={subtitle}
      trailing={<AppIcon name={icons.chevronRight} color={theme.colors.onSurfaceVariant} />}
      onPress={onPress}
      divider
    />
  );

  return (
    <>
      <View style={[styles.row, { gap: theme.spacing.base, marginBottom: theme.spacing.base }]}>
        <Pressable
          onPress={() => setPicking(true)}
          accessibilityRole="button"
          accessibilityLabel={strings.profiles.changePicture}>
          <Avatar name={profile.name} avatar={profile.avatar} size="profile" />
        </Pressable>
        <View style={styles.flex}>
          <AppText variant="headline-lg" accessibilityRole="header">
            {profile.name}
          </AppText>
          {sharedBy ? (
            <AppText variant="body-md" tone="variant">
              {strings.share.sharedBy(sharedBy)}
            </AppText>
          ) : null}
        </View>
        <AppButton variant="text" label={strings.common.edit} onPress={() => setRenaming(true)} />
      </View>

      {showCard ? (
        <Card style={{ gap: theme.spacing.sm, marginBottom: theme.spacing.sm }}>
          {medical ? (
            <View>
              <AppText variant="body-sm" tone="variant">
                {strings.care.emergency}
              </AppText>
              <AppText variant="body-lg">{medical}</AppText>
            </View>
          ) : null}
          {next ? (
            <View>
              <AppText variant="body-sm" tone="variant">
                {strings.profiles.nextVisit}
              </AppText>
              <AppText variant="body-lg">
                {strings.visits.title(strings.visits.kinds[next.kind], nextDoctor?.name ?? null)}
              </AppText>
              <AppText variant="body-md" tone="variant">
                {visitWhen(next, today)}
              </AppText>
            </View>
          ) : null}
          {emergency?.contactPhone ? (
            <AppButton
              icon={icons.call}
              label={strings.care.callContact(emergency.contactName ?? emergency.contactPhone)}
              onPress={() => dial(emergency.contactPhone!)}
              fullWidth
            />
          ) : null}
        </Card>
      ) : null}

      {line(
        icons.tabMedicinesInactive,
        strings.profiles.medicines,
        strings.profiles.medicineCount(medicines.length),
        () => {
          setProfileFilter(id);
          router.navigate('/medicines');
        },
      )}
      {line(
        icons.appointment,
        strings.care.appointments,
        strings.profiles.visitCount(upcoming.length),
        () => openPart('visits'),
      )}
      {line(icons.doctor, strings.care.doctors, strings.profiles.doctorCount(doctors.length), () =>
        openPart('doctors'),
      )}
      {line(icons.clinic, strings.clinics.group, strings.profiles.clinicCount(clinics.length), () =>
        openPart('clinics'),
      )}
      {line(
        icons.prescription,
        strings.prescriptions.group,
        strings.profiles.prescriptionCount(prescriptions.length),
        () => openPart('prescriptions'),
      )}
      {line(icons.emergency, strings.care.emergency, medical || strings.care.emergencyHint, () =>
        router.push({ pathname: '/emergency/[profileId]', params: { profileId: id } }),
      )}
      {line(
        icons.report,
        making ? strings.report.making : strings.report.title,
        strings.report.hint,
        openReport,
      )}
      {line(icons.holders, strings.holders.title, phones, () => openPart('phones'))}
      <ListRow
        icon={icons.settings}
        title={strings.profiles.settingsTitle(profile.name)}
        subtitle={strings.profiles.settingsHint}
        trailing={<AppIcon name={icons.chevronRight} color={theme.colors.onSurfaceVariant} />}
        onPress={() => openPart('settings')}
      />

      <Sheet
        visible={picking}
        onDismiss={() => setPicking(false)}
        title={strings.profiles.changePicture}>
        {sharedBy ? (
          <AppText variant="body-md" tone="variant">
            {strings.profiles.pictureLocal}
          </AppText>
        ) : null}
        <AvatarPicker
          selected={profile.avatar.kind === 'emoji' ? profile.avatar.emoji : null}
          onEmoji={(emoji) => {
            setPicking(false);
            const old = setLocalAvatar(profile.id, { emoji });
            if (old) deleteLocalFile(old);
          }}
          onPhoto={(picked) => {
            setPicking(false);
            saveLocalAvatar(picked)
              .then((photo) => {
                const old = setLocalAvatar(profile.id, { photo });
                if (old) deleteLocalFile(old);
              })
              .catch(() => showSnackbar(strings.photos.failed));
          }}
        />
      </Sheet>
      {renaming ? (
        <RenameSheet
          name={profile.name}
          onSave={(name) => updateProfile(profile.id, { name })}
          onDismiss={() => setRenaming(false)}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
});

import { useRouter, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { ColorSwatches } from '@/components/ColorSwatches';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { FormSection, SwitchRow, TimeField } from '@/components/Fields';
import { ListRow } from '@/components/ListRow';
import { PhotoStrip } from '@/components/PhotoStrip';
import { setProfileFilter } from '@/components/ProfileSwitcher';
import { Screen } from '@/components/Screen';
import { Sheet } from '@/components/Sheet';
import { TextField } from '@/components/TextField';
import { DAY_SLOTS } from '@/domain/constants';
import { slotMinute } from '@/domain/schedule';
import { useDevicePrefs, useMedicines, useProfiles, useSlotTimes } from '@/db/queries';
import { deleteProfile, setRemindOnDevice, setSlotTime, updateProfile } from '@/db/repos/profiles';
import { requestNotifications } from '@/features/reminders';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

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

export default function ProfileScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const profile = useProfiles().find((p) => p.id === id);
  const medicines = useMedicines().filter((m) => m.profileId === id);
  const slotTimes = useSlotTimes();
  const prefs = useDevicePrefs().get(id);
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!profile) {
    return (
      <Screen back padBottomInset>
        <EmptyState icon={icons.profiles} title={strings.profiles.notFound} hint="" />
      </Screen>
    );
  }

  const remind = prefs?.remindOnDevice ?? false;

  return (
    <Screen back padBottomInset>
      <View style={[styles.header, { gap: theme.spacing.base, marginBottom: theme.spacing.sm }]}>
        <Avatar name={profile.name} color={profile.color} size="profile" />
        <View style={styles.flex}>
          <AppText variant="headline-lg" accessibilityRole="header">
            {profile.name}
          </AppText>
        </View>
        <AppButton variant="text" label={strings.common.edit} onPress={() => setRenaming(true)} />
      </View>

      <ListRow
        icon={icons.tabMedicinesInactive}
        title={strings.profiles.medicines}
        subtitle={strings.profiles.medicineCount(medicines.length)}
        onPress={() => {
          setProfileFilter(profile.id);
          router.navigate('/medicines');
        }}
        divider
      />
      <SwitchRow
        icon={remind ? icons.bell : icons.bellOff}
        title={strings.profiles.remindHere}
        subtitle={strings.profiles.remindHereHint}
        value={remind}
        onValueChange={(on) => {
          setRemindOnDevice(profile.id, on);
          if (on) void requestNotifications();
        }}
      />

      <FormSection title={strings.profiles.doseTimes}>
        {DAY_SLOTS.map((slot) => (
          <TimeField
            key={slot}
            label={strings.slots[slot]}
            minute={slotMinute(slotTimes, profile.id, slot)}
            onChange={(minute) => setSlotTime(profile.id, slot, minute)}
          />
        ))}
      </FormSection>

      <FormSection title={strings.profiles.color}>
        <ColorSwatches
          value={profile.color}
          onChange={(color) => updateProfile(profile.id, { color })}
        />
      </FormSection>

      <FormSection title={strings.profiles.prescriptions}>
        <PhotoStrip ownerType="prescription" ownerId={profile.id} profileId={profile.id} />
      </FormSection>

      <View style={{ marginTop: theme.spacing.xl }}>
        <AppButton
          variant="destructive"
          icon={icons.delete}
          label={strings.profiles.delete}
          onPress={() => setConfirmDelete(true)}
        />
      </View>

      {renaming ? (
        <RenameSheet
          name={profile.name}
          onSave={(name) => updateProfile(profile.id, { name })}
          onDismiss={() => setRenaming(false)}
        />
      ) : null}
      <ConfirmDialog
        visible={confirmDelete}
        title={strings.profiles.deleteTitle(profile.name)}
        body={strings.profiles.deleteBody}
        confirmLabel={strings.common.delete}
        destructive
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          deleteProfile(profile.id);
          router.back();
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
});

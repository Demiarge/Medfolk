import { useRouter, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { ColorSwatches } from '@/components/ColorSwatches';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { FormSection, SwitchRow, TimeField } from '@/components/Fields';
import { IconButton } from '@/components/IconButton';
import { ListRow } from '@/components/ListRow';
import { setProfileFilter } from '@/components/ProfileSwitcher';
import { Screen } from '@/components/Screen';
import { Sheet } from '@/components/Sheet';
import { TextField } from '@/components/TextField';
import { DAY_SLOTS } from '@/domain/constants';
import { todayLocal } from '@/domain/dates';
import { slotMinute } from '@/domain/schedule';
import { useDevicePrefs, useMedicines, useProfiles, useSlotTimes } from '@/db/queries';
import {
  useAppointments,
  useClinics,
  useContacts,
  useDoctors,
  useEmergency,
} from '@/db/repos/care';
import {
  deleteProfile,
  setDevicePref,
  setRemindOnDevice,
  setSlotTime,
  updateProfile,
} from '@/db/repos/profiles';
import { refreshCalendarExport, toggleCalendarExport } from '@/features/calendar-export';
import { CallSheet } from '@/features/Contacts';
import { PrescriptionsSection, useVisitWhen } from '@/features/Prescriptions';
import { dial } from '@/features/CareForms';
import { requestNotifications } from '@/features/reminders';
import { shareDoctorReport } from '@/features/report';
import { ShareSection, sharedWithNames, useSharedBy } from '@/features/Sharing';
import { useNow } from '@/hooks/use-now';
import { showSnackbar } from '@/state/ui-store';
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
  const [making, setMaking] = useState(false);
  const sharedBy = useSharedBy(id);
  const sharedWith = confirmDelete ? sharedWithNames(id) : [];
  const now = useNow();
  const doctors = useDoctors(id);
  const today = todayLocal(now);
  const upcoming = useAppointments(id).filter((a) => !a.doneAt && a.visitDate >= today);
  const clinics = useClinics(id);
  const contacts = useContacts(id);
  const [callingDoctor, setCallingDoctor] = useState<string | null>(null);
  const visitWhen = useVisitWhen();
  const emergency = useEmergency(id);
  const emergencySummary =
    [
      emergency?.bloodGroup,
      emergency?.allergies ? `${strings.care.allergies}: ${emergency.allergies}` : null,
    ]
      .filter(Boolean)
      .join(' · ') || strings.care.emergencyEmpty;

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
          {sharedBy ? (
            <AppText variant="body-md" tone="variant">
              {strings.share.sharedBy(sharedBy)}
            </AppText>
          ) : null}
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
      <SwitchRow
        icon={icons.missed}
        title={strings.alerts.toggle}
        subtitle={strings.alerts.hint}
        value={prefs?.missedDoseAlerts ?? false}
        onValueChange={(on) => {
          setDevicePref(profile.id, 'missedDoseAlerts', on);
          if (on) void requestNotifications();
        }}
      />
      <SwitchRow
        icon={icons.date}
        title={strings.calendarExport.toggle}
        subtitle={strings.calendarExport.hint}
        value={prefs?.calendarExport ?? false}
        onValueChange={(on) => void toggleCalendarExport(profile.id, on)}
      />
      {prefs?.calendarExport ? (
        <>
          <SwitchRow
            icon={icons.bell}
            title={strings.visits.alertsToggle}
            subtitle={strings.visits.alertsHint}
            value={prefs.calendarAlerts}
            onValueChange={(on) => {
              setDevicePref(profile.id, 'calendarAlerts', on);
              void refreshCalendarExport();
            }}
          />
          <AppText variant="body-md" tone="variant">
            {strings.visits.exportNote}
          </AppText>
        </>
      ) : null}

      <FormSection title={strings.care.emergency}>
        <ListRow
          icon={icons.emergency}
          title={strings.care.emergency}
          subtitle={emergencySummary}
          trailing={<AppIcon name={icons.chevronRight} color={theme.colors.onSurfaceVariant} />}
          onPress={() =>
            router.push({ pathname: '/emergency/[profileId]', params: { profileId: profile.id } })
          }
        />
        {emergency?.contactPhone ? (
          <AppButton
            variant="secondary"
            icon={icons.call}
            label={strings.care.callContact(emergency.contactName ?? emergency.contactPhone)}
            onPress={() => dial(emergency.contactPhone!)}
            fullWidth
          />
        ) : null}
      </FormSection>

      <FormSection title={strings.care.appointments}>
        {upcoming.length === 0 ? (
          <AppText variant="body-md" tone="variant">
            {strings.care.noAppointments}
          </AppText>
        ) : (
          upcoming.map((a) => {
            const doctor = doctors.find((d) => d.id === a.doctorId);
            return (
              <ListRow
                key={a.id}
                icon={a.kind === 'revisit' ? icons.revisit : icons.appointment}
                title={strings.visits.title(strings.visits.kinds[a.kind], doctor?.name ?? null)}
                subtitle={visitWhen(a, today)}
                onPress={() =>
                  router.push({
                    pathname: '/appointment/[id]',
                    params: { id: a.id, profileId: profile.id },
                  })
                }
                divider
              />
            );
          })
        )}
        <AppButton
          variant="text"
          icon={icons.add}
          label={strings.care.addAppointment}
          onPress={() =>
            router.push({ pathname: '/appointment/new', params: { profileId: profile.id } })
          }
        />
      </FormSection>

      <FormSection title={strings.care.doctors}>
        {doctors.map((d) => (
          <ListRow
            key={d.id}
            icon={icons.doctor}
            title={d.name}
            subtitle={
              [d.specialty, clinics.find((c) => c.id === d.clinicId)?.name]
                .filter(Boolean)
                .join(' · ') || undefined
            }
            trailing={
              <IconButton
                icon={icons.call}
                accessibilityLabel={strings.care.call(d.name)}
                onPress={() => setCallingDoctor(d.id)}
              />
            }
            onPress={() =>
              router.push({
                pathname: '/doctor/[id]',
                params: { id: d.id, profileId: profile.id },
              })
            }
            divider
          />
        ))}
        <AppButton
          variant="text"
          icon={icons.add}
          label={strings.care.addDoctor}
          onPress={() =>
            router.push({ pathname: '/doctor/new', params: { profileId: profile.id } })
          }
        />
      </FormSection>

      <FormSection title={strings.clinics.group}>
        {clinics.length === 0 ? (
          <AppText variant="body-md" tone="variant">
            {strings.clinics.none}
          </AppText>
        ) : null}
        {clinics.map((c) => (
          <ListRow
            key={c.id}
            icon={icons.clinic}
            title={c.name}
            subtitle={[c.branch, c.address].filter(Boolean).join(' · ') || undefined}
            onPress={() =>
              router.push({ pathname: '/clinic/[id]', params: { id: c.id, profileId: profile.id } })
            }
            divider
          />
        ))}
        <AppButton
          variant="text"
          icon={icons.add}
          label={strings.clinics.add}
          onPress={() =>
            router.push({ pathname: '/clinic/new', params: { profileId: profile.id } })
          }
        />
      </FormSection>

      <PrescriptionsSection profileId={profile.id} />

      <FormSection title={strings.report.title}>
        <ListRow
          icon={icons.report}
          title={making ? strings.report.making : strings.report.title}
          subtitle={strings.report.hint}
          onPress={() => {
            if (making) return;
            setMaking(true);
            shareDoctorReport(profile.id)
              .catch(() => showSnackbar(strings.report.failed))
              .finally(() => setMaking(false));
          }}
        />
      </FormSection>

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

      <ShareSection profileId={profile.id} name={profile.name} />

      {(() => {
        const doctor = doctors.find((d) => d.id === callingDoctor);
        return (
          <CallSheet
            visible={doctor != null}
            onDismiss={() => setCallingDoctor(null)}
            title={strings.contacts.sheetTitle(doctor?.name ?? '')}
            doctor={doctor}
            clinic={clinics.find((c) => c.id === doctor?.clinicId)}
            contacts={contacts}
          />
        );
      })()}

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
        body={
          sharedWith.length
            ? `${strings.profiles.deleteBody} ${strings.share.deleteSharedBody(sharedWith.join(', '))}`
            : strings.profiles.deleteBody
        }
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

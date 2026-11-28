import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppText } from '@/components/AppText';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { FormSection, SwitchRow, TimeField } from '@/components/Fields';
import { IconButton } from '@/components/IconButton';
import { ListRow } from '@/components/ListRow';
import { DAY_SLOTS } from '@/domain/constants';
import { todayLocal } from '@/domain/dates';
import { slotMinute } from '@/domain/schedule';
import { useDevicePrefs, useSlotTimes, type Profile } from '@/db/queries';
import { useAppointments, useClinics, useContacts, useDoctors } from '@/db/repos/care';
import { deleteProfile, setDevicePref, setRemindOnDevice, setSlotTime } from '@/db/repos/profiles';
import { refreshCalendarExport, toggleCalendarExport } from '@/features/calendar-export';
import { CallSheet } from '@/features/Contacts';
import { useVisitWhen } from '@/features/Prescriptions';
import { requestNotifications } from '@/features/reminders';
import { ShareSection, sharedWithNames } from '@/features/Sharing';
import { useNow } from '@/hooks/use-now';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

/** Upcoming doctor visits of one profile. */
export function VisitsPart({ profileId }: { profileId: string }) {
  const router = useRouter();
  const today = todayLocal(useNow());
  const doctors = useDoctors(profileId);
  const upcoming = useAppointments(profileId).filter((a) => !a.doneAt && a.visitDate >= today);
  const visitWhen = useVisitWhen();

  return (
    <>
      {upcoming.length === 0 ? (
        <AppText variant="body-md" tone="variant">
          {strings.care.noAppointments}
        </AppText>
      ) : null}
      {upcoming.map((a) => {
        const doctor = doctors.find((d) => d.id === a.doctorId);
        return (
          <ListRow
            key={a.id}
            icon={a.kind === 'revisit' ? icons.revisit : icons.appointment}
            title={strings.visits.title(strings.visits.kinds[a.kind], doctor?.name ?? null)}
            subtitle={visitWhen(a, today)}
            onPress={() =>
              router.push({ pathname: '/appointment/[id]', params: { id: a.id, profileId } })
            }
            divider
          />
        );
      })}
      <AppButton
        variant="text"
        icon={icons.add}
        label={strings.care.addAppointment}
        onPress={() => router.push({ pathname: '/appointment/new', params: { profileId } })}
      />
    </>
  );
}

/** Doctors of one profile, each with a call button. */
export function DoctorsPart({ profileId }: { profileId: string }) {
  const router = useRouter();
  const doctors = useDoctors(profileId);
  const clinics = useClinics(profileId);
  const contacts = useContacts(profileId);
  const [calling, setCalling] = useState<string | null>(null);
  const doctor = doctors.find((d) => d.id === calling);

  return (
    <>
      {doctors.length === 0 ? (
        <AppText variant="body-md" tone="variant">
          {strings.profiles.noDoctors}
        </AppText>
      ) : null}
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
              onPress={() => setCalling(d.id)}
            />
          }
          onPress={() => router.push({ pathname: '/doctor/[id]', params: { id: d.id, profileId } })}
          divider
        />
      ))}
      <AppButton
        variant="text"
        icon={icons.add}
        label={strings.care.addDoctor}
        onPress={() => router.push({ pathname: '/doctor/new', params: { profileId } })}
      />
      <CallSheet
        visible={doctor != null}
        onDismiss={() => setCalling(null)}
        title={strings.contacts.sheetTitle(doctor?.name ?? '')}
        doctor={doctor}
        clinic={clinics.find((c) => c.id === doctor?.clinicId)}
        contacts={contacts}
      />
    </>
  );
}

/** Hospitals and clinics of one profile. */
export function ClinicsPart({ profileId }: { profileId: string }) {
  const router = useRouter();
  const clinics = useClinics(profileId);

  return (
    <>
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
          onPress={() => router.push({ pathname: '/clinic/[id]', params: { id: c.id, profileId } })}
          divider
        />
      ))}
      <AppButton
        variant="text"
        icon={icons.add}
        label={strings.clinics.add}
        onPress={() => router.push({ pathname: '/clinic/new', params: { profileId } })}
      />
    </>
  );
}

/** Things set once: reminders on this phone, dose times, sharing, delete. */
export function ProfileSettingsPart({
  profile,
  onDeleted,
}: {
  profile: Profile;
  onDeleted: () => void;
}) {
  const theme = useAppTheme();
  const prefs = useDevicePrefs().get(profile.id);
  const slotTimes = useSlotTimes();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const sharedWith = confirmDelete ? sharedWithNames(profile.id) : [];
  const remind = prefs?.remindOnDevice ?? false;

  return (
    <>
      <FormSection title={strings.profiles.onThisPhone}>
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

      <ShareSection profileId={profile.id} name={profile.name} />

      <View style={{ marginTop: theme.spacing.xxl }}>
        <AppButton
          variant="destructive"
          icon={icons.delete}
          label={strings.profiles.delete}
          onPress={() => setConfirmDelete(true)}
        />
      </View>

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
          onDeleted();
        }}
      />
    </>
  );
}

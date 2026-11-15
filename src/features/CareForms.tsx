import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { ChipRow, FilterChip } from '@/components/Chips';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DateField, FormSection, TimeField } from '@/components/Fields';
import { PhotoStrip } from '@/components/PhotoStrip';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { addDays, atLocal, minuteOfDay, todayLocal, type LocalDate } from '@/domain/dates';
import {
  deleteAppointment,
  deleteDoctor,
  saveAppointment,
  saveDoctor,
  saveEmergency,
  useAppointments,
  useDoctors,
  useEmergency,
} from '@/db/repos/care';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

const BLOOD_GROUPS = ['A+', 'A−', 'B+', 'B−', 'AB+', 'AB−', 'O+', 'O−'] as const;
const DEFAULT_VISIT_MINUTE = 10 * 60;

export function dial(phone: string) {
  void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`);
}

export function DoctorEditor({ doctorId, profileId }: { doctorId?: string; profileId: string }) {
  const router = useRouter();
  const theme = useAppTheme();
  const existing = useDoctors(profileId).find((d) => d.id === doctorId);
  const [name, setName] = useState(existing?.name ?? '');
  const [specialty, setSpecialty] = useState(existing?.specialty ?? '');
  const [phone, setPhone] = useState(existing?.phone ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = () => {
    if (!name.trim()) {
      setError(strings.care.doctorNameRequired);
      return;
    }
    saveDoctor({ profileId, name, specialty, phone, notes }, existing?.id);
    router.back();
  };

  return (
    <Screen
      title={existing ? strings.care.editDoctor : strings.care.newDoctor}
      back
      padBottomInset
      footer={<AppButton label={strings.common.save} onPress={save} fullWidth />}>
      <View style={{ gap: theme.spacing.md }}>
        <TextField
          label={strings.care.doctorName}
          value={name}
          onChangeText={setName}
          error={error}
          autoFocus={!existing}
        />
        <TextField
          label={strings.care.specialty}
          placeholder={strings.care.specialtyPlaceholder}
          value={specialty}
          onChangeText={setSpecialty}
        />
        <TextField
          label={strings.care.phone}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
        />
        <TextField label={strings.care.notes} value={notes} onChangeText={setNotes} multiline />
        {existing?.phone ? (
          <AppButton
            variant="secondary"
            icon={icons.call}
            label={strings.care.call(existing.name)}
            onPress={() => dial(existing.phone!)}
            fullWidth
          />
        ) : null}
      </View>

      {existing ? (
        <>
          <FormSection title={strings.care.doctorPrescriptions}>
            <PhotoStrip ownerType="prescription" ownerId={existing.id} profileId={profileId} />
          </FormSection>
          <View style={{ marginTop: theme.spacing.xl }}>
            <AppButton
              variant="destructive"
              icon={icons.delete}
              label={strings.care.deleteDoctor}
              onPress={() => setConfirmDelete(true)}
            />
          </View>
          <ConfirmDialog
            visible={confirmDelete}
            title={strings.care.deleteDoctorTitle(existing.name)}
            body={strings.care.deleteDoctorBody}
            confirmLabel={strings.common.delete}
            destructive
            onDismiss={() => setConfirmDelete(false)}
            onConfirm={() => {
              setConfirmDelete(false);
              deleteDoctor(existing.id);
              router.back();
            }}
          />
        </>
      ) : null}
    </Screen>
  );
}

export function AppointmentEditor({
  appointmentId,
  profileId,
}: {
  appointmentId?: string;
  profileId: string;
}) {
  const router = useRouter();
  const theme = useAppTheme();
  const doctors = useDoctors(profileId);
  const existing = useAppointments(profileId).find((a) => a.id === appointmentId);
  const [date, setDate] = useState<LocalDate>(() =>
    existing ? todayLocal(existing.startsAt) : addDays(todayLocal(), 1),
  );
  const [minute, setMinute] = useState(() =>
    existing ? minuteOfDay(new Date(existing.startsAt)) : DEFAULT_VISIT_MINUTE,
  );
  const [doctorId, setDoctorId] = useState<string | null>(
    existing ? existing.doctorId : (doctors[0]?.id ?? null),
  );
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = () => {
    saveAppointment({ profileId, doctorId, startsAt: atLocal(date, minute), notes }, existing?.id);
    router.back();
  };

  return (
    <Screen
      title={existing ? strings.care.editAppointment : strings.care.newAppointment}
      back
      padBottomInset
      footer={<AppButton label={strings.common.save} onPress={save} fullWidth />}>
      <View style={{ gap: theme.spacing.md }}>
        <DateField label={strings.care.date} value={date} onChange={setDate} />
        <TimeField label={strings.care.time} minute={minute} onChange={setMinute} />
        <TextField label={strings.care.notes} value={notes} onChangeText={setNotes} multiline />
      </View>
      <FormSection title={strings.care.whichDoctor}>
        <ChipRow>
          {doctors.map((d) => (
            <FilterChip
              key={d.id}
              label={d.name}
              selected={doctorId === d.id}
              onPress={() => setDoctorId(d.id)}
            />
          ))}
          <FilterChip
            label={strings.care.noDoctor}
            selected={doctorId == null}
            onPress={() => setDoctorId(null)}
          />
        </ChipRow>
        <AppButton
          variant="text"
          icon={icons.add}
          label={strings.care.addDoctor}
          onPress={() => router.push({ pathname: '/doctor/new', params: { profileId } })}
        />
      </FormSection>

      {existing ? (
        <>
          <View style={{ marginTop: theme.spacing.xl }}>
            <AppButton
              variant="destructive"
              icon={icons.delete}
              label={strings.care.deleteAppointment}
              onPress={() => setConfirmDelete(true)}
            />
          </View>
          <ConfirmDialog
            visible={confirmDelete}
            title={strings.care.deleteAppointmentTitle}
            confirmLabel={strings.common.delete}
            destructive
            onDismiss={() => setConfirmDelete(false)}
            onConfirm={() => {
              setConfirmDelete(false);
              deleteAppointment(existing.id);
              router.back();
            }}
          />
        </>
      ) : null}
    </Screen>
  );
}

export function EmergencyEditor({ profileId }: { profileId: string }) {
  const router = useRouter();
  const theme = useAppTheme();
  const existing = useEmergency(profileId);
  const [bloodGroup, setBloodGroup] = useState<string | null>(existing?.bloodGroup ?? null);
  const [allergies, setAllergies] = useState(existing?.allergies ?? '');
  const [contactName, setContactName] = useState(existing?.contactName ?? '');
  const [contactPhone, setContactPhone] = useState(existing?.contactPhone ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');

  const save = () => {
    saveEmergency(profileId, { bloodGroup, allergies, contactName, contactPhone, notes });
    showSnackbar(strings.care.saved);
    router.back();
  };

  return (
    <Screen
      title={strings.care.emergency}
      back
      padBottomInset
      footer={<AppButton label={strings.common.save} onPress={save} fullWidth />}>
      {existing?.contactPhone ? (
        <AppButton
          icon={icons.call}
          label={strings.care.callContact(existing.contactName ?? existing.contactPhone)}
          onPress={() => dial(existing.contactPhone!)}
          fullWidth
        />
      ) : null}
      <FormSection title={strings.care.bloodGroup}>
        <ChipRow>
          {BLOOD_GROUPS.map((g) => (
            <FilterChip
              key={g}
              label={g}
              selected={bloodGroup === g}
              onPress={() => setBloodGroup(g)}
            />
          ))}
          <FilterChip
            label={strings.care.bloodUnknown}
            selected={bloodGroup == null}
            onPress={() => setBloodGroup(null)}
          />
        </ChipRow>
      </FormSection>
      <View style={{ gap: theme.spacing.md, marginTop: theme.spacing.lg }}>
        <TextField
          label={strings.care.allergies}
          placeholder={strings.care.allergiesPlaceholder}
          value={allergies}
          onChangeText={setAllergies}
          multiline
        />
      </View>
      <FormSection title={strings.care.contact}>
        <TextField
          label={strings.care.contactName}
          value={contactName}
          onChangeText={setContactName}
        />
        <TextField
          label={strings.care.contactPhone}
          value={contactPhone}
          onChangeText={setContactPhone}
          keyboardType="phone-pad"
        />
      </FormSection>
      <View style={{ gap: theme.spacing.md, marginTop: theme.spacing.lg }}>
        <TextField label={strings.care.notes} value={notes} onChangeText={setNotes} multiline />
      </View>
    </Screen>
  );
}

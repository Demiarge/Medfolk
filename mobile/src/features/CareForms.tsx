import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { ChipRow, FilterChip } from '@/components/Chips';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DateField, FormSection, TimeField } from '@/components/Fields';
import { PhotoStrip } from '@/components/PhotoStrip';
import { Screen } from '@/components/Screen';
import { Sheet } from '@/components/Sheet';
import { TextField } from '@/components/TextField';
import type { AppointmentKind } from '@/domain/constants';
import type { ContactDraft } from '@/domain/contacts';
import { addDays, todayLocal, type LocalDate } from '@/domain/dates';
import {
  DEFAULT_REMINDER_MINUTE,
  DEFAULT_REMINDER_OFFSETS,
  MAX_OFFSET_DAYS,
  parseOffsets,
  REMINDER_OFFSET_CHOICES,
} from '@/domain/visits';
import {
  deleteAppointment,
  deleteClinic,
  deleteDoctor,
  saveAppointment,
  saveClinic,
  saveDoctor,
  saveEmergency,
  useAppointments,
  useClinics,
  useContacts,
  useDoctors,
  useEmergency,
  usePrescriptions,
} from '@/db/repos/care';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

import { CallSheet, ContactsEditor, draftsFrom } from './Contacts';

const BLOOD_GROUPS = ['A+', 'A−', 'B+', 'B−', 'AB+', 'AB−', 'O+', 'O−'] as const;
const DEFAULT_VISIT_MINUTE = 10 * 60;

export function dial(phone: string) {
  void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`);
}

function DeleteButton({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useAppTheme();
  return (
    <View style={{ marginTop: theme.spacing.xl }}>
      <AppButton variant="destructive" icon={icons.delete} label={label} onPress={onPress} />
    </View>
  );
}

// ---- clinic -------------------------------------------------------------------

export function ClinicEditor({ clinicId, profileId }: { clinicId?: string; profileId: string }) {
  const router = useRouter();
  const theme = useAppTheme();
  const existing = useClinics(profileId).find((c) => c.id === clinicId);
  const allContacts = useContacts(profileId);
  const [name, setName] = useState(existing?.name ?? '');
  const [branch, setBranch] = useState(existing?.branch ?? '');
  const [address, setAddress] = useState(existing?.address ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [contactList, setContactList] = useState<ContactDraft[]>(() =>
    draftsFrom(allContacts.filter((c) => c.ownerId === clinicId)),
  );
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = () => {
    if (!name.trim()) {
      setError(strings.clinics.nameRequired);
      return;
    }
    saveClinic({ profileId, name, branch, address, notes, contacts: contactList }, existing?.id);
    router.back();
  };

  return (
    <Screen
      title={existing ? strings.clinics.editTitle : strings.clinics.newTitle}
      back
      padBottomInset
      footer={<AppButton label={strings.common.save} onPress={save} fullWidth />}>
      <View style={{ gap: theme.spacing.md }}>
        <TextField
          label={strings.clinics.name}
          placeholder={strings.clinics.namePlaceholder}
          value={name}
          onChangeText={setName}
          error={error}
          autoFocus={!existing}
        />
        <TextField label={strings.clinics.branch} value={branch} onChangeText={setBranch} />
        <TextField
          label={strings.clinics.address}
          value={address}
          onChangeText={setAddress}
          multiline
        />
      </View>
      <FormSection title={strings.contacts.title}>
        <ContactsEditor value={contactList} onChange={setContactList} />
      </FormSection>
      <View style={{ marginTop: theme.spacing.lg }}>
        <TextField label={strings.clinics.notes} value={notes} onChangeText={setNotes} multiline />
      </View>
      {existing ? (
        <>
          <DeleteButton label={strings.clinics.delete} onPress={() => setConfirmDelete(true)} />
          <ConfirmDialog
            visible={confirmDelete}
            title={strings.clinics.deleteTitle(existing.name)}
            body={strings.clinics.deleteBody}
            confirmLabel={strings.common.delete}
            destructive
            onDismiss={() => setConfirmDelete(false)}
            onConfirm={() => {
              setConfirmDelete(false);
              deleteClinic(existing.id);
              router.back();
            }}
          />
        </>
      ) : null}
    </Screen>
  );
}

/** Chips to pick one of the profile's clinics, or none. */
export function ClinicPicker({
  profileId,
  value,
  onChange,
}: {
  profileId: string;
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const router = useRouter();
  const clinics = useClinics(profileId);
  return (
    <FormSection title={strings.clinics.pick}>
      <ChipRow>
        {clinics.map((c) => (
          <FilterChip
            key={c.id}
            label={c.name}
            icon={icons.clinic}
            selected={value === c.id}
            onPress={() => onChange(c.id)}
          />
        ))}
        <FilterChip
          label={strings.clinics.notSet}
          selected={value == null}
          onPress={() => onChange(null)}
        />
      </ChipRow>
      <AppButton
        variant="text"
        icon={icons.add}
        label={strings.clinics.add}
        onPress={() => router.push({ pathname: '/clinic/new', params: { profileId } })}
      />
    </FormSection>
  );
}

// ---- doctor -------------------------------------------------------------------

export function DoctorEditor({
  doctorId,
  profileId,
  openCall,
}: {
  doctorId?: string;
  profileId: string;
  openCall?: boolean;
}) {
  const router = useRouter();
  const theme = useAppTheme();
  const existing = useDoctors(profileId).find((d) => d.id === doctorId);
  const clinics = useClinics(profileId);
  const allContacts = useContacts(profileId);
  const [name, setName] = useState(existing?.name ?? '');
  const [specialty, setSpecialty] = useState(existing?.specialty ?? '');
  const [clinicId, setClinicId] = useState<string | null>(existing?.clinicId ?? null);
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [contactList, setContactList] = useState<ContactDraft[]>(() =>
    draftsFrom(allContacts.filter((c) => c.ownerId === doctorId)),
  );
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [calling, setCalling] = useState(openCall ?? false);

  const save = () => {
    if (!name.trim()) {
      setError(strings.care.doctorNameRequired);
      return;
    }
    saveDoctor(
      { profileId, name, specialty, clinicId, notes, contacts: contactList },
      existing?.id,
    );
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
        {existing ? (
          <AppButton
            variant="secondary"
            icon={icons.call}
            label={strings.contacts.call}
            onPress={() => setCalling(true)}
            fullWidth
          />
        ) : null}
      </View>
      <ClinicPicker profileId={profileId} value={clinicId} onChange={setClinicId} />
      <FormSection title={strings.contacts.title}>
        <ContactsEditor value={contactList} onChange={setContactList} />
      </FormSection>
      <View style={{ marginTop: theme.spacing.lg }}>
        <TextField label={strings.care.notes} value={notes} onChangeText={setNotes} multiline />
      </View>

      {existing ? (
        <>
          <FormSection title={strings.care.doctorPrescriptions}>
            <PhotoStrip ownerType="prescription" ownerId={existing.id} profileId={profileId} />
          </FormSection>
          <DeleteButton label={strings.care.deleteDoctor} onPress={() => setConfirmDelete(true)} />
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
          <CallSheet
            visible={calling}
            onDismiss={() => setCalling(false)}
            title={strings.contacts.sheetTitle(existing.name)}
            doctor={existing}
            clinic={clinics.find((c) => c.id === existing.clinicId)}
            contacts={allContacts}
          />
        </>
      ) : null}
    </Screen>
  );
}

// ---- reminders chips --------------------------------------------------------

/** "Remind me": same day, 1, 2, 4 days before, plus any custom number of days. */
export function ReminderChips({
  offsets,
  onChange,
  minute,
  onMinute,
}: {
  offsets: number[];
  onChange: (next: number[]) => void;
  minute: number;
  onMinute: (m: number) => void;
}) {
  const [custom, setCustom] = useState(false);
  const [days, setDays] = useState('');
  const choices = [...new Set([...REMINDER_OFFSET_CHOICES, ...offsets])].sort((a, b) => a - b);
  const toggle = (n: number) =>
    onChange(offsets.includes(n) ? offsets.filter((o) => o !== n) : [...offsets, n]);
  return (
    <FormSection title={strings.visits.remindMe}>
      <ChipRow>
        {choices.map((n) => (
          <FilterChip
            key={n}
            label={strings.visits.offsets(n)}
            selected={offsets.includes(n)}
            onPress={() => toggle(n)}
          />
        ))}
        <FilterChip
          label={strings.visits.custom}
          selected={false}
          onPress={() => setCustom(true)}
        />
      </ChipRow>
      <TimeField label={strings.visits.reminderTime} minute={minute} onChange={onMinute} />
      {custom ? (
        <Sheet
          visible
          onDismiss={() => setCustom(false)}
          title={strings.visits.customTitle}
          footer={
            <AppButton
              label={strings.common.save}
              onPress={() => {
                const n = Number(days);
                if (Number.isInteger(n) && n >= 0 && n <= MAX_OFFSET_DAYS && !offsets.includes(n)) {
                  onChange([...offsets, n]);
                }
                setDays('');
                setCustom(false);
              }}
              fullWidth
            />
          }>
          <TextField
            label={strings.visits.customField}
            value={days}
            onChangeText={(t) => setDays(t.replace(/\D/g, '').slice(0, 2))}
            keyboardType="number-pad"
            autoFocus
          />
        </Sheet>
      ) : null}
    </FormSection>
  );
}

// ---- visit ----------------------------------------------------------------------

export function AppointmentEditor({
  appointmentId,
  profileId,
  prescriptionId: presetPrescription,
  kind: presetKind,
  date: presetDate,
}: {
  appointmentId?: string;
  profileId: string;
  prescriptionId?: string;
  kind?: AppointmentKind;
  date?: LocalDate;
}) {
  const router = useRouter();
  const theme = useAppTheme();
  const doctors = useDoctors(profileId);
  const prescriptionList = usePrescriptions(profileId).filter((p) => p.status === 'active');
  const existing = useAppointments(profileId).find((a) => a.id === appointmentId);
  const preset = prescriptionList.find((p) => p.id === presetPrescription);
  const [kind, setKind] = useState<AppointmentKind>(existing?.kind ?? presetKind ?? 'visit');
  const [date, setDate] = useState<LocalDate>(
    () => existing?.visitDate || presetDate || addDays(todayLocal(), 1),
  );
  const [minute, setMinute] = useState<number | null>(() =>
    existing
      ? existing.visitMinute
      : (presetKind ?? 'visit') === 'revisit'
        ? null
        : DEFAULT_VISIT_MINUTE,
  );
  const [doctorId, setDoctorId] = useState<string | null>(
    existing ? existing.doctorId : (preset?.doctorId ?? doctors[0]?.id ?? null),
  );
  const [clinicId, setClinicId] = useState<string | null>(
    existing ? existing.clinicId : (preset?.clinicId ?? null),
  );
  const [prescriptionId, setPrescriptionId] = useState<string | null>(
    existing ? existing.prescriptionId : (presetPrescription ?? null),
  );
  const [offsets, setOffsets] = useState<number[]>(() =>
    existing ? parseOffsets(existing.reminderOffsetsDays) : [...DEFAULT_REMINDER_OFFSETS],
  );
  const [reminderMinute, setReminderMinute] = useState(
    existing?.reminderMinute ?? DEFAULT_REMINDER_MINUTE,
  );
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = () => {
    saveAppointment(
      {
        profileId,
        kind,
        doctorId,
        clinicId,
        prescriptionId,
        visitDate: date,
        visitMinute: minute,
        reminderOffsetsDays: offsets,
        reminderMinute,
        notes,
      },
      existing?.id,
    );
    router.back();
  };

  return (
    <Screen
      title={existing ? strings.care.editAppointment : strings.care.newAppointment}
      back
      padBottomInset
      footer={<AppButton label={strings.common.save} onPress={save} fullWidth />}>
      <FormSection title={strings.visits.kind}>
        <ChipRow>
          {(['visit', 'revisit'] as const).map((k) => (
            <FilterChip
              key={k}
              label={strings.visits.kinds[k]}
              icon={k === 'revisit' ? icons.revisit : icons.appointment}
              selected={kind === k}
              onPress={() => setKind(k)}
            />
          ))}
        </ChipRow>
      </FormSection>
      <View style={{ gap: theme.spacing.md, marginTop: theme.spacing.lg }}>
        <DateField label={strings.care.date} value={date} onChange={setDate} />
        <ChipRow>
          <FilterChip
            label={strings.visits.noTime}
            selected={minute == null}
            onPress={() => setMinute(null)}
          />
          <FilterChip
            label={strings.visits.hasTime}
            selected={minute != null}
            onPress={() => setMinute(minute ?? DEFAULT_VISIT_MINUTE)}
          />
        </ChipRow>
        {minute != null ? (
          <TimeField label={strings.care.time} minute={minute} onChange={setMinute} />
        ) : null}
      </View>
      <ReminderChips
        offsets={offsets}
        onChange={setOffsets}
        minute={reminderMinute}
        onMinute={setReminderMinute}
      />
      <FormSection title={strings.care.whichDoctor}>
        <ChipRow>
          {doctors.map((d) => (
            <FilterChip
              key={d.id}
              label={d.name}
              selected={doctorId === d.id}
              onPress={() => {
                setDoctorId(d.id);
                if (d.clinicId) setClinicId(d.clinicId);
              }}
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
      <ClinicPicker profileId={profileId} value={clinicId} onChange={setClinicId} />
      {prescriptionList.length ? (
        <FormSection title={strings.visits.prescription}>
          <ChipRow>
            {prescriptionList.map((p) => (
              <FilterChip
                key={p.id}
                label={p.title}
                icon={icons.prescription}
                selected={prescriptionId === p.id}
                onPress={() => setPrescriptionId(p.id)}
              />
            ))}
            <FilterChip
              label={strings.visits.noPrescription}
              selected={prescriptionId == null}
              onPress={() => setPrescriptionId(null)}
            />
          </ChipRow>
        </FormSection>
      ) : null}
      <View style={{ marginTop: theme.spacing.lg }}>
        <TextField label={strings.care.notes} value={notes} onChangeText={setNotes} multiline />
      </View>

      {existing ? (
        <>
          <DeleteButton
            label={strings.care.deleteAppointment}
            onPress={() => setConfirmDelete(true)}
          />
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

// ---- emergency --------------------------------------------------------------------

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

import { and, eq, isNull } from 'drizzle-orm';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { ChipRow, FilterChip } from '@/components/Chips';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DateField, FormSection, pickDate } from '@/components/Fields';
import { ListRow } from '@/components/ListRow';
import { PhotoStrip } from '@/components/PhotoStrip';
import { Screen } from '@/components/Screen';
import { Sheet } from '@/components/Sheet';
import { StatusChip } from '@/components/StatusChip';
import { TextField } from '@/components/TextField';
import { todayLocal, type LocalDate } from '@/domain/dates';
import { unsortedPrescriptionFiles } from '@/domain/files';
import type { UpdateChoice } from '@/domain/prescriptions';
import {
  DEFAULT_REMINDER_MINUTE,
  DEFAULT_REMINDER_OFFSETS,
  daysUntil,
  parseOffsets,
  REVISIT_QUICK_DAYS,
  revisitDate,
} from '@/domain/visits';
import { db } from '@/db/client';
import { useDbQuery } from '@/db/live';
import { useMedicines, type Medicine } from '@/db/queries';
import {
  deleteAppointment,
  deletePrescription,
  moveFileToPrescription,
  revisitFor,
  saveAppointment,
  savePrescription,
  setPrescriptionStatus,
  updatePrescription,
  useAppointments,
  useClinics,
  useContacts,
  useDoctors,
  usePrescriptions,
  type Appointment,
  type Prescription,
} from '@/db/repos/care';
import { photos } from '@/db/schema';
import { formatShortDate, medicineTitle, useFormatters } from '@/format';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

import { ClinicPicker } from './CareForms';
import { CallSheet } from './Contacts';
import { photoFile, photoUri } from './photos';

type FileRow = typeof photos.$inferSelect;

function usePrescriptionFiles(profileId: string): FileRow[] {
  return useDbQuery(
    [photos],
    () =>
      db
        .select()
        .from(photos)
        .where(
          and(
            eq(photos.profileId, profileId),
            eq(photos.ownerType, 'prescription'),
            isNull(photos.deletedAt),
          ),
        )
        .all(),
    profileId,
  );
}

/** "Sat, 6 Dec · in 15 days" (with the time when there is one). */
export function useVisitWhen() {
  const f = useFormatters();
  return (visit: Pick<Appointment, 'visitDate' | 'visitMinute'>, today = todayLocal()) => {
    const date =
      visit.visitMinute != null
        ? `${formatShortDate(visit.visitDate)}, ${f.time(visit.visitMinute)}`
        : formatShortDate(visit.visitDate);
    return strings.visits.when(date, strings.visits.rel(daysUntil(today, visit.visitDate)));
  };
}

// ---- profile section ---------------------------------------------------------

function PrescriptionCard({
  p,
  doctor,
  clinic,
  medCount,
  fileCount,
  revisit,
  profileId,
}: {
  p: Prescription;
  doctor?: string;
  clinic?: string;
  medCount: number;
  fileCount: number;
  revisit?: Appointment;
  profileId: string;
}) {
  const router = useRouter();
  const theme = useAppTheme();
  const when = useVisitWhen();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() =>
        router.push({ pathname: '/prescription/[id]', params: { id: p.id, profileId } })
      }
      android_ripple={{ color: theme.colors.ripple }}
      style={{
        padding: theme.spacing.md,
        gap: theme.spacing.xs,
        borderRadius: theme.radius.md,
        backgroundColor: theme.colors.surfaceRaised,
      }}>
      <View style={[styles.row, { gap: theme.spacing.sm }]}>
        <AppIcon name={icons.prescription} />
        <AppText variant="label-lg" style={styles.flex}>
          {p.title}
        </AppText>
        {p.status !== 'active' ? (
          <StatusChip kind="skipped" label={strings.prescriptions.status[p.status]} />
        ) : null}
      </View>
      <AppText variant="body-md" tone="variant">
        {[doctor, clinic, strings.prescriptions.issued(formatShortDate(p.issuedOn))]
          .filter(Boolean)
          .join(' · ')}
      </AppText>
      {revisit && !revisit.doneAt ? (
        <View style={[styles.row, { gap: theme.spacing.sm }]}>
          <AppIcon name={icons.revisit} size={theme.sizes.iconInChip} color={theme.colors.info} />
          <AppText variant="body-md">{strings.prescriptions.nextRevisit(when(revisit))}</AppText>
        </View>
      ) : null}
      <AppText variant="body-sm" tone="variant">
        {strings.prescriptions.counts(medCount, fileCount)}
      </AppText>
    </Pressable>
  );
}

/** Prescriptions grouped by clinic, then doctor; finished and replaced ones folded away. */
export function PrescriptionsSection({ profileId }: { profileId: string }) {
  const router = useRouter();
  const theme = useAppTheme();
  const list = usePrescriptions(profileId);
  const doctors = useDoctors(profileId);
  const clinics = useClinics(profileId);
  const medicines = useMedicines().filter((m) => m.profileId === profileId);
  const files = usePrescriptionFiles(profileId);
  const visits = useAppointments(profileId);
  const [showOlder, setShowOlder] = useState(false);

  const doctorName = (id: string | null) => doctors.find((d) => d.id === id)?.name;
  const clinicName = (id: string | null) => clinics.find((c) => c.id === id)?.name;
  const active = list.filter((p) => p.status === 'active');
  const older = list.filter((p) => p.status !== 'active');
  const groupKey = (p: Prescription) =>
    `${clinicName(p.clinicId) ?? '~'}|${doctorName(p.doctorId) ?? '~'}`;
  const sorted = [...active].sort((a, b) => groupKey(a).localeCompare(groupKey(b)));

  const card = (p: Prescription) => (
    <PrescriptionCard
      key={p.id}
      p={p}
      profileId={profileId}
      doctor={doctorName(p.doctorId)}
      clinic={clinicName(p.clinicId)}
      medCount={medicines.filter((m) => m.prescriptionId === p.id).length}
      fileCount={files.filter((f) => f.ownerId === p.id).length}
      revisit={revisitFor(p.id, visits)}
    />
  );

  return (
    <FormSection title={strings.prescriptions.group}>
      {list.length === 0 ? (
        <AppText variant="body-md" tone="variant">
          {strings.prescriptions.none}
        </AppText>
      ) : null}
      {sorted.map((p, i) => {
        const group = clinicName(p.clinicId) ?? doctorName(p.doctorId) ?? '';
        const prev = i > 0 ? sorted[i - 1]! : null;
        const prevGroup = prev
          ? (clinicName(prev.clinicId) ?? doctorName(prev.doctorId) ?? '')
          : '';
        const header = group && group !== prevGroup ? group : null;
        return (
          <View key={p.id} style={{ gap: theme.spacing.xs }}>
            {header ? (
              <AppText variant="label-md" tone="variant">
                {header}
              </AppText>
            ) : null}
            {card(p)}
          </View>
        );
      })}
      {older.length ? (
        <AppButton
          variant="text"
          icon={showOlder ? icons.chevronDown : icons.chevronRight}
          label={strings.prescriptions.older(older.length)}
          onPress={() => setShowOlder(!showOlder)}
        />
      ) : null}
      {showOlder ? older.map(card) : null}
      <AppButton
        variant="text"
        icon={icons.add}
        label={strings.prescriptions.add}
        onPress={() => router.push({ pathname: '/prescription/new', params: { profileId } })}
      />
      <UnsortedFiles profileId={profileId} prescriptions={list} files={files} />
    </FormSection>
  );
}

/** Prescription files saved before prescriptions had pages: nothing disappears. */
function UnsortedFiles({
  profileId,
  prescriptions,
  files,
}: {
  profileId: string;
  prescriptions: Prescription[];
  files: FileRow[];
}) {
  const theme = useAppTheme();
  const unsorted = unsortedPrescriptionFiles(files, new Set(prescriptions.map((p) => p.id)));
  const [moving, setMoving] = useState<FileRow | null>(null);
  if (!unsorted.length) return null;
  return (
    <View style={{ gap: theme.spacing.sm, marginTop: theme.spacing.md }}>
      <AppText variant="label-lg">{strings.prescriptions.unsorted}</AppText>
      <AppText variant="body-md" tone="variant">
        {strings.prescriptions.unsortedHint}
      </AppText>
      {unsorted.map((f) => (
        <ListRow
          key={f.id}
          icon={f.mimeType === 'application/pdf' ? icons.pdf : undefined}
          leading={
            f.mimeType === 'application/pdf' ? undefined : (
              <Image
                source={{ uri: photoUri(f.fileName) }}
                contentFit="cover"
                style={{
                  width: theme.sizes.avatarList,
                  height: theme.sizes.avatarList,
                  borderRadius: theme.radius.sm,
                }}
              />
            )
          }
          title={f.displayName ?? formatShortDate(todayLocal(f.createdAt))}
          subtitle={strings.prescriptions.moveTo}
          onPress={() => setMoving(f)}
          divider
        />
      ))}
      <Sheet
        visible={moving != null}
        onDismiss={() => setMoving(null)}
        title={strings.prescriptions.moveTo}>
        {prescriptions.length === 0 ? (
          <AppText variant="body-lg" tone="variant">
            {strings.prescriptions.none}
          </AppText>
        ) : (
          prescriptions.map((p) => (
            <ListRow
              key={p.id}
              icon={icons.prescription}
              title={p.title}
              subtitle={formatShortDate(p.issuedOn)}
              onPress={() => {
                if (moving) moveFileToPrescription(moving.id, p.id);
                setMoving(null);
                showSnackbar(strings.prescriptions.moved);
              }}
            />
          ))
        )}
      </Sheet>
    </View>
  );
}

// ---- form --------------------------------------------------------------------------

export function PrescriptionForm({
  prescriptionId,
  profileId,
}: {
  prescriptionId?: string;
  profileId: string;
}) {
  const router = useRouter();
  const theme = useAppTheme();
  const existing = usePrescriptions(profileId).find((p) => p.id === prescriptionId);
  const doctors = useDoctors(profileId);
  const [title, setTitle] = useState(existing?.title ?? '');
  const [issuedOn, setIssuedOn] = useState<LocalDate>(existing?.issuedOn ?? todayLocal());
  const [doctorId, setDoctorId] = useState<string | null>(existing?.doctorId ?? null);
  const [clinicId, setClinicId] = useState<string | null>(existing?.clinicId ?? null);
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    if (!title.trim()) {
      setError(strings.prescriptions.titleRequired);
      return;
    }
    const id = savePrescription(
      { profileId, title, issuedOn, doctorId, clinicId, notes },
      existing?.id,
    );
    if (existing) router.back();
    else router.replace({ pathname: '/prescription/[id]', params: { id, profileId } });
  };

  return (
    <Screen
      title={existing ? strings.prescriptions.editTitle : strings.prescriptions.newTitle}
      back
      padBottomInset
      footer={<AppButton label={strings.common.save} onPress={save} fullWidth />}>
      <View style={{ gap: theme.spacing.md }}>
        <TextField
          label={strings.prescriptions.title}
          placeholder={strings.prescriptions.titlePlaceholder}
          value={title}
          onChangeText={setTitle}
          error={error}
          autoFocus={!existing}
        />
        <DateField label={strings.prescriptions.issuedOn} value={issuedOn} onChange={setIssuedOn} />
      </View>
      <FormSection title={strings.prescriptions.doctor}>
        <ChipRow>
          {doctors.map((d) => (
            <FilterChip
              key={d.id}
              label={d.name}
              selected={doctorId === d.id}
              onPress={() => {
                setDoctorId(d.id);
                // The clinic defaults to the doctor's.
                if (d.clinicId) setClinicId(d.clinicId);
              }}
            />
          ))}
          <FilterChip
            label={strings.prescriptions.noDoctor}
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
      <View style={{ marginTop: theme.spacing.lg }}>
        <TextField
          label={strings.prescriptions.notes}
          value={notes}
          onChangeText={setNotes}
          multiline
        />
      </View>
    </Screen>
  );
}

// ---- revisit card --------------------------------------------------------------------

export function RevisitCard({ prescription }: { prescription: Prescription }) {
  const router = useRouter();
  const theme = useAppTheme();
  const when = useVisitWhen();
  const visits = useAppointments(prescription.profileId);
  const revisit = revisitFor(prescription.id, visits);
  const open = revisit && !revisit.doneAt ? revisit : undefined;

  const setDate = (date: LocalDate) => {
    saveAppointment(
      {
        profileId: prescription.profileId,
        kind: 'revisit',
        doctorId: open?.doctorId ?? prescription.doctorId,
        clinicId: open?.clinicId ?? prescription.clinicId,
        prescriptionId: prescription.id,
        visitDate: date,
        visitMinute: open?.visitMinute ?? null,
        reminderOffsetsDays: open
          ? parseOffsets(open.reminderOffsetsDays)
          : [...DEFAULT_REMINDER_OFFSETS],
        reminderMinute: open?.reminderMinute ?? DEFAULT_REMINDER_MINUTE,
        notes: open?.notes ?? null,
      },
      open?.id,
    );
  };

  return (
    <FormSection title={strings.visits.revisitCard}>
      <View
        style={{
          gap: theme.spacing.sm,
          padding: theme.spacing.md,
          borderRadius: theme.radius.md,
          backgroundColor: theme.colors.surfaceRaised,
        }}>
        <View style={[styles.row, { gap: theme.spacing.sm }]}>
          <AppIcon name={icons.revisit} color={theme.colors.info} />
          <AppText variant="body-lg" style={styles.flex}>
            {open ? when(open) : strings.visits.noRevisit}
          </AppText>
        </View>
        <AppText variant="body-md" tone="variant">
          {strings.visits.setRevisit}
        </AppText>
        <ChipRow>
          {REVISIT_QUICK_DAYS.map((days) => {
            const date = revisitDate(prescription.issuedOn, days);
            return (
              <FilterChip
                key={days}
                label={strings.visits.revisitIn(days)}
                selected={open?.visitDate === date}
                onPress={() => setDate(date)}
              />
            );
          })}
          <FilterChip
            label={strings.visits.pickDate}
            icon={icons.date}
            selected={false}
            onPress={() =>
              pickDate(open?.visitDate ?? revisitDate(prescription.issuedOn, 15), setDate)
            }
          />
        </ChipRow>
        {open ? (
          <View style={[styles.row, { gap: theme.spacing.sm, flexWrap: 'wrap' }]}>
            <AppButton
              variant="secondary"
              icon={icons.bell}
              label={strings.visits.remindMe}
              onPress={() =>
                router.push({
                  pathname: '/appointment/[id]',
                  params: { id: open.id, profileId: prescription.profileId },
                })
              }
            />
            <AppButton
              variant="text"
              label={strings.visits.removeRevisit}
              onPress={() => deleteAppointment(open.id)}
            />
          </View>
        ) : null}
      </View>
    </FormSection>
  );
}

// ---- detail ----------------------------------------------------------------------------

export function PrescriptionDetail({
  prescriptionId,
  profileId,
  change,
  openCall,
}: {
  prescriptionId: string;
  profileId: string;
  /** Medicine ids picked "Change" in Update prescription. */
  change?: string[];
  /** Opened from a reminder's "Call clinic". */
  openCall?: boolean;
}) {
  const router = useRouter();
  const theme = useAppTheme();
  const list = usePrescriptions(profileId);
  const p = list.find((x) => x.id === prescriptionId);
  const doctors = useDoctors(profileId);
  const clinics = useClinics(profileId);
  const contacts = useContacts(profileId);
  const medicines = useMedicines().filter((m) => m.prescriptionId === prescriptionId);
  const [calling, setCalling] = useState(openCall ?? false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!p) {
    return <Screen back padBottomInset />;
  }
  const doctor = doctors.find((d) => d.id === p.doctorId);
  const clinic = clinics.find((c) => c.id === p.clinicId);
  const replacement = list.find((x) => x.replacesId === p.id);
  const toChange = medicines.filter((m) => change?.includes(m.id));

  return (
    <Screen
      title={p.title}
      subtitle={[
        strings.prescriptions.issued(formatShortDate(p.issuedOn)),
        doctor?.name,
        clinic?.name,
      ]
        .filter(Boolean)
        .join(' · ')}
      back
      padBottomInset>
      <View style={{ gap: theme.spacing.sm }}>
        {p.status !== 'active' ? (
          <StatusChip kind="skipped" label={strings.prescriptions.status[p.status]} />
        ) : null}
        {replacement ? (
          <ListRow
            icon={icons.prescription}
            title={strings.prescriptions.replacedBy}
            subtitle={formatShortDate(replacement.issuedOn)}
            onPress={() =>
              router.replace({
                pathname: '/prescription/[id]',
                params: { id: replacement.id, profileId },
              })
            }
          />
        ) : null}
        {doctor || clinic ? (
          <AppButton
            variant="secondary"
            icon={icons.call}
            label={strings.contacts.call}
            onPress={() => setCalling(true)}
            fullWidth
          />
        ) : null}
      </View>

      {change ? (
        <View
          style={{
            marginTop: theme.spacing.md,
            padding: theme.spacing.md,
            gap: theme.spacing.xs,
            borderRadius: theme.radius.md,
            backgroundColor: theme.colors.infoContainer,
          }}>
          <AppText variant="body-lg" style={{ color: theme.colors.onInfoContainer }}>
            {strings.prescriptions.attachPrompt}
          </AppText>
          {toChange.length ? (
            <AppText variant="body-md" style={{ color: theme.colors.onInfoContainer }}>
              {strings.prescriptions.changeNext(toChange.length)}
            </AppText>
          ) : null}
        </View>
      ) : null}

      <FormSection title={strings.prescriptions.files}>
        <PhotoStrip ownerType="prescription" ownerId={p.id} profileId={profileId} allowPdf />
      </FormSection>

      {p.status === 'active' ? <RevisitCard prescription={p} /> : null}

      <FormSection title={strings.prescriptions.medicines}>
        {medicines.length === 0 ? (
          <AppText variant="body-md" tone="variant">
            {strings.prescriptions.noMedicines}
          </AppText>
        ) : (
          medicines.map((m: Medicine) => (
            <ListRow
              key={m.id}
              icon={icons.tabMedicinesInactive}
              title={medicineTitle(m)}
              subtitle={
                toChange.some((c) => c.id === m.id)
                  ? strings.prescriptions.choice.change
                  : undefined
              }
              onPress={() =>
                router.push(
                  toChange.some((c) => c.id === m.id)
                    ? { pathname: '/medicine/edit/[id]', params: { id: m.id } }
                    : { pathname: '/medicine/[id]', params: { id: m.id } },
                )
              }
              divider
            />
          ))
        )}
      </FormSection>

      <View style={{ marginTop: theme.spacing.xl, gap: theme.spacing.sm }}>
        {p.status === 'active' ? (
          <AppButton
            icon={icons.revisit}
            label={strings.prescriptions.update}
            onPress={() =>
              router.push({
                pathname: '/prescription/update/[id]',
                params: { id: p.id, profileId },
              })
            }
            fullWidth
          />
        ) : null}
        <AppButton
          variant="secondary"
          icon={icons.edit}
          label={strings.prescriptions.editTitle}
          onPress={() =>
            router.push({ pathname: '/prescription/edit/[id]', params: { id: p.id, profileId } })
          }
          fullWidth
        />
        {p.status === 'replaced' ? null : (
          <AppButton
            variant="secondary"
            icon={p.status === 'active' ? icons.check : icons.resume}
            label={
              p.status === 'active'
                ? strings.prescriptions.markFinished
                : strings.prescriptions.markActive
            }
            onPress={() => {
              setPrescriptionStatus(p.id, p.status === 'active' ? 'finished' : 'active');
              if (p.status === 'active') showSnackbar(strings.prescriptions.finished);
            }}
            fullWidth
          />
        )}
        <AppButton
          variant="destructive"
          icon={icons.delete}
          label={strings.prescriptions.delete}
          onPress={() => setConfirmDelete(true)}
        />
      </View>

      <CallSheet
        visible={calling}
        onDismiss={() => setCalling(false)}
        title={strings.contacts.sheetTitle(clinic?.name ?? doctor?.name ?? '')}
        doctor={doctor}
        clinic={clinic}
        contacts={contacts}
      />
      <ConfirmDialog
        visible={confirmDelete}
        title={strings.prescriptions.deleteTitle(p.title)}
        body={strings.prescriptions.deleteBody}
        confirmLabel={strings.common.delete}
        destructive
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          for (const name of deletePrescription(p.id)) {
            const file = photoFile(name);
            if (file.exists) file.delete();
          }
          router.back();
        }}
      />
    </Screen>
  );
}

// ---- update ------------------------------------------------------------------------------

export function UpdatePrescription({
  prescriptionId,
  profileId,
}: {
  prescriptionId: string;
  profileId: string;
}) {
  const router = useRouter();
  const theme = useAppTheme();
  const p = usePrescriptions(profileId).find((x) => x.id === prescriptionId);
  const medicines = useMedicines().filter((m) => m.prescriptionId === prescriptionId);
  const [choices, setChoices] = useState<Record<string, UpdateChoice>>({});

  if (!p) return <Screen back padBottomInset />;

  const apply = () => {
    const newId = updatePrescription(p.id, choices);
    const change = medicines.filter((m) => choices[m.id] === 'change').map((m) => m.id);
    router.replace({
      pathname: '/prescription/[id]',
      params: { id: newId, profileId, change: change.join(',') || '-' },
    });
  };

  return (
    <Screen
      title={strings.prescriptions.updateTitle}
      subtitle={p.title}
      back
      padBottomInset
      footer={<AppButton label={strings.prescriptions.apply} onPress={apply} fullWidth />}>
      <AppText variant="body-lg">{strings.prescriptions.updateHint}</AppText>
      <View style={{ gap: theme.spacing.lg, marginTop: theme.spacing.lg }}>
        {medicines.length === 0 ? (
          <AppText variant="body-md" tone="variant">
            {strings.prescriptions.noMedicines}
          </AppText>
        ) : (
          medicines.map((m) => (
            <View key={m.id} style={{ gap: theme.spacing.sm }}>
              <AppText variant="label-lg">{medicineTitle(m)}</AppText>
              <ChipRow>
                {(['keep', 'stop', 'change'] as const).map((c) => (
                  <FilterChip
                    key={c}
                    label={strings.prescriptions.choice[c]}
                    selected={(choices[m.id] ?? 'keep') === c}
                    onPress={() => setChoices({ ...choices, [m.id]: c })}
                  />
                ))}
              </ChipRow>
            </View>
          ))
        )}
        <AppText variant="body-md" tone="variant">
          {strings.prescriptions.stopHint}
        </AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
});

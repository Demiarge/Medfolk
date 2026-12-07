import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import type { AppointmentKind, ContactOwnerType, PrescriptionStatus } from '@/domain/constants';
import type { ContactDraft } from '@/domain/contacts';
import { normalizeContacts } from '@/domain/contacts';
import { todayLocal, type LocalDate } from '@/domain/dates';
import { planPrescriptionUpdate, type UpdateChoice } from '@/domain/prescriptions';
import { normalizeName } from '@/domain/text';
import { serializeOffsets, visitStartsAt } from '@/domain/visits';

import { db } from '../client';
import { useDbQuery } from '../live';
import {
  appointments,
  clinics,
  contacts,
  doctors,
  emergencyInfo,
  medicines,
  photos,
  prescriptions,
} from '../schema';
import { write, type Writer } from '../write';

export type Doctor = typeof doctors.$inferSelect;
export type Appointment = typeof appointments.$inferSelect;
export type EmergencyInfo = typeof emergencyInfo.$inferSelect;
export type Clinic = typeof clinics.$inferSelect;
export type Contact = typeof contacts.$inferSelect;
export type Prescription = typeof prescriptions.$inferSelect;

const blankToNull = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);

type ProfileTable =
  typeof doctors | typeof appointments | typeof clinics | typeof contacts | typeof prescriptions;

/** Live rows, of one profile when given. */
const live = (table: ProfileTable, profileId?: string) =>
  profileId
    ? and(eq(table.profileId, profileId), isNull(table.deletedAt))
    : isNull(table.deletedAt);

export const readCare = {
  doctors: (profileId?: string): Doctor[] =>
    db.select().from(doctors).where(live(doctors, profileId)).orderBy(asc(doctors.name)).all(),
  appointments: (profileId?: string): Appointment[] =>
    db
      .select()
      .from(appointments)
      .where(live(appointments, profileId))
      .orderBy(asc(appointments.startsAt))
      .all(),
  emergency: (profileId: string): EmergencyInfo | undefined =>
    db
      .select()
      .from(emergencyInfo)
      .where(and(eq(emergencyInfo.id, profileId), isNull(emergencyInfo.deletedAt)))
      .get(),
  clinics: (profileId?: string): Clinic[] =>
    db.select().from(clinics).where(live(clinics, profileId)).orderBy(asc(clinics.name)).all(),
  contacts: (profileId?: string): Contact[] =>
    db
      .select()
      .from(contacts)
      .where(live(contacts, profileId))
      .orderBy(asc(contacts.sortOrder))
      .all(),
  prescriptions: (profileId?: string): Prescription[] =>
    db
      .select()
      .from(prescriptions)
      .where(live(prescriptions, profileId))
      .orderBy(desc(prescriptions.issuedOn))
      .all(),
};

export function useDoctors(profileId?: string): Doctor[] {
  return useDbQuery([doctors], () => readCare.doctors(profileId), profileId ?? '');
}

export function useAppointments(profileId?: string): Appointment[] {
  return useDbQuery([appointments], () => readCare.appointments(profileId), profileId ?? '');
}

export function useEmergency(profileId: string): EmergencyInfo | undefined {
  return useDbQuery([emergencyInfo], () => readCare.emergency(profileId), profileId);
}

export function useClinics(profileId?: string): Clinic[] {
  return useDbQuery([clinics], () => readCare.clinics(profileId), profileId ?? '');
}

export function useContacts(profileId?: string): Contact[] {
  return useDbQuery([contacts], () => readCare.contacts(profileId), profileId ?? '');
}

export function usePrescriptions(profileId?: string): Prescription[] {
  return useDbQuery([prescriptions], () => readCare.prescriptions(profileId), profileId ?? '');
}

// ---- contacts ----------------------------------------------------------------

/** Makes an owner's contacts match the list: updates by id, adds new, deletes the rest. */
function replaceContacts(
  w: Writer,
  profileId: string,
  ownerType: ContactOwnerType,
  ownerId: string,
  drafts: readonly ContactDraft[],
) {
  const existing = w.tx
    .select()
    .from(contacts)
    .where(and(eq(contacts.ownerId, ownerId), isNull(contacts.deletedAt)))
    .all();
  const wanted = normalizeContacts(drafts);
  const keep = new Set<string>();
  wanted.forEach((d, sortOrder) => {
    const fields = { kind: d.kind, label: d.label || null, value: d.value, sortOrder };
    const current = d.id ? existing.find((c) => c.id === d.id) : undefined;
    if (current) {
      keep.add(current.id);
      const same =
        current.kind === fields.kind &&
        current.label === fields.label &&
        current.value === fields.value &&
        current.sortOrder === sortOrder;
      if (!same) {
        w.tx
          .update(contacts)
          .set({ ...fields, ...w.meta() })
          .where(eq(contacts.id, current.id))
          .run();
      }
    } else {
      w.tx
        .insert(contacts)
        .values({ id: randomUUID(), profileId, ownerType, ownerId, ...fields, ...w.created() })
        .run();
    }
  });
  for (const c of existing) {
    if (!keep.has(c.id)) w.tx.update(contacts).set(w.deleted()).where(eq(contacts.id, c.id)).run();
  }
}

// ---- clinics -----------------------------------------------------------------

export type ClinicInput = {
  profileId: string;
  name: string;
  branch: string | null;
  address: string | null;
  notes: string | null;
  contacts: ContactDraft[];
};

export function saveClinic(input: ClinicInput, existingId?: string): string {
  const id = existingId ?? randomUUID();
  const fields = {
    name: normalizeName(input.name),
    branch: blankToNull(input.branch),
    address: blankToNull(input.address),
    notes: blankToNull(input.notes),
  };
  write((w) => {
    if (existingId) {
      w.tx
        .update(clinics)
        .set({ ...fields, ...w.meta() })
        .where(eq(clinics.id, id))
        .run();
    } else {
      w.tx
        .insert(clinics)
        .values({ id, profileId: input.profileId, ...fields, ...w.created() })
        .run();
    }
    replaceContacts(w, input.profileId, 'clinic', id, input.contacts);
  });
  return id;
}

/** Doctors, prescriptions and visits that pointed at it just lose the link. */
export function deleteClinic(id: string) {
  write((w) => {
    w.tx.update(clinics).set(w.deleted()).where(eq(clinics.id, id)).run();
    for (const table of [doctors, prescriptions, appointments]) {
      const linked = w.tx
        .select({ id: table.id })
        .from(table)
        .where(and(eq(table.clinicId, id), isNull(table.deletedAt)))
        .all();
      for (const row of linked) {
        w.tx
          .update(table)
          .set({ clinicId: null, ...w.meta() })
          .where(eq(table.id, row.id))
          .run();
      }
    }
    replaceContacts(w, '', 'clinic', id, []);
  });
}

// ---- doctors -----------------------------------------------------------------

export type DoctorInput = {
  profileId: string;
  name: string;
  specialty: string | null;
  clinicId: string | null;
  notes: string | null;
  contacts: ContactDraft[];
};

export function saveDoctor(input: DoctorInput, existingId?: string): string {
  const id = existingId ?? randomUUID();
  const fields = {
    name: normalizeName(input.name),
    specialty: blankToNull(input.specialty),
    clinicId: input.clinicId,
    notes: blankToNull(input.notes),
  };
  write((w) => {
    if (existingId) {
      w.tx
        .update(doctors)
        .set({ ...fields, ...w.meta() })
        .where(eq(doctors.id, id))
        .run();
    } else {
      w.tx
        .insert(doctors)
        .values({ id, profileId: input.profileId, ...fields, ...w.created() })
        .run();
    }
    replaceContacts(w, input.profileId, 'doctor', id, input.contacts);
  });
  return id;
}

export function deleteDoctor(id: string) {
  write((w) => {
    w.tx.update(doctors).set(w.deleted()).where(eq(doctors.id, id)).run();
    replaceContacts(w, '', 'doctor', id, []);
  });
}

// ---- visits ------------------------------------------------------------------

export type AppointmentInput = {
  profileId: string;
  kind: AppointmentKind;
  doctorId: string | null;
  clinicId: string | null;
  prescriptionId: string | null;
  visitDate: LocalDate;
  visitMinute: number | null;
  reminderOffsetsDays: number[];
  reminderMinute: number;
  notes: string | null;
};

export function saveAppointment(input: AppointmentInput, existingId?: string): string {
  const id = existingId ?? randomUUID();
  const fields = {
    kind: input.kind,
    doctorId: input.doctorId,
    clinicId: input.clinicId,
    prescriptionId: input.prescriptionId,
    visitDate: input.visitDate,
    visitMinute: input.visitMinute,
    startsAt: visitStartsAt(input.visitDate, input.visitMinute),
    reminderOffsetsDays: serializeOffsets(input.reminderOffsetsDays),
    reminderMinute: input.reminderMinute,
    notes: blankToNull(input.notes),
    doneAt: null,
  };
  write((w) => {
    if (existingId) {
      w.tx
        .update(appointments)
        .set({ ...fields, ...w.meta() })
        .where(eq(appointments.id, id))
        .run();
    } else {
      w.tx
        .insert(appointments)
        .values({ id, profileId: input.profileId, ...fields, ...w.created() })
        .run();
    }
  });
  return id;
}

export function markAppointmentDone(id: string) {
  write((w) => {
    w.tx
      .update(appointments)
      .set({ doneAt: w.now, ...w.meta() })
      .where(eq(appointments.id, id))
      .run();
  });
}

export function deleteAppointment(id: string) {
  write((w) => {
    w.tx.update(appointments).set(w.deleted()).where(eq(appointments.id, id)).run();
  });
}

/** The revisit linked to a prescription (one per prescription). */
export function revisitFor(prescriptionId: string, list: readonly Appointment[]) {
  return list.find((a) => a.prescriptionId === prescriptionId && a.kind === 'revisit');
}

// ---- prescriptions -----------------------------------------------------------

export type PrescriptionInput = {
  profileId: string;
  doctorId: string | null;
  clinicId: string | null;
  issuedOn: LocalDate;
  title: string;
  notes: string | null;
};

export function savePrescription(input: PrescriptionInput, existingId?: string): string {
  const id = existingId ?? randomUUID();
  const fields = {
    doctorId: input.doctorId,
    clinicId: input.clinicId,
    issuedOn: input.issuedOn,
    title: input.title.trim(),
    notes: blankToNull(input.notes),
  };
  write((w) => {
    if (existingId) {
      w.tx
        .update(prescriptions)
        .set({ ...fields, ...w.meta() })
        .where(eq(prescriptions.id, id))
        .run();
    } else {
      w.tx
        .insert(prescriptions)
        .values({ id, profileId: input.profileId, ...fields, status: 'active', ...w.created() })
        .run();
    }
  });
  return id;
}

export function setPrescriptionStatus(id: string, status: PrescriptionStatus) {
  write((w) => {
    w.tx
      .update(prescriptions)
      .set({ status, ...w.meta() })
      .where(eq(prescriptions.id, id))
      .run();
  });
}

/**
 * Soft-deletes the prescription. Its files go with it; medicines and visits only lose
 * the link. Returns the file names so the caller can remove them from storage.
 */
export function deletePrescription(id: string): string[] {
  return write((w) => {
    w.tx.update(prescriptions).set(w.deleted()).where(eq(prescriptions.id, id)).run();
    for (const table of [medicines, appointments]) {
      const linked = w.tx
        .select({ id: table.id })
        .from(table)
        .where(and(eq(table.prescriptionId, id), isNull(table.deletedAt)))
        .all();
      for (const row of linked) {
        w.tx
          .update(table)
          .set({ prescriptionId: null, ...w.meta() })
          .where(eq(table.id, row.id))
          .run();
      }
    }
    const files = w.tx
      .select({ id: photos.id, fileName: photos.fileName })
      .from(photos)
      .where(and(eq(photos.ownerId, id), isNull(photos.deletedAt)))
      .all();
    for (const f of files) w.tx.update(photos).set(w.deleted()).where(eq(photos.id, f.id)).run();
    return files.map((f) => f.fileName);
  });
}

/** Files an old (unsorted) prescription file under a prescription. */
export function moveFileToPrescription(fileId: string, prescriptionId: string) {
  write((w) => {
    w.tx
      .update(photos)
      .set({ ownerId: prescriptionId, ...w.meta() })
      .where(eq(photos.id, fileId))
      .run();
  });
}

/**
 * "Update prescription": a new prescription replaces the old one (same doctor, clinic and
 * title), the old one is marked replaced, and each old medicine is kept, stopped or moved
 * for changing. Returns the new prescription's id.
 */
export function updatePrescription(
  oldId: string,
  choices: Readonly<Record<string, UpdateChoice>>,
  today: LocalDate = todayLocal(),
): string {
  const newId = randomUUID();
  write((w) => {
    const old = w.tx.select().from(prescriptions).where(eq(prescriptions.id, oldId)).get();
    if (!old) return;
    w.tx
      .insert(prescriptions)
      .values({
        id: newId,
        profileId: old.profileId,
        doctorId: old.doctorId,
        clinicId: old.clinicId,
        issuedOn: today,
        title: old.title,
        notes: null,
        status: 'active',
        replacesId: old.id,
        ...w.created(),
      })
      .run();
    w.tx
      .update(prescriptions)
      .set({ status: 'replaced', ...w.meta() })
      .where(eq(prescriptions.id, oldId))
      .run();
    const meds = w.tx
      .select()
      .from(medicines)
      .where(and(eq(medicines.prescriptionId, oldId), isNull(medicines.deletedAt)))
      .all();
    for (const op of planPrescriptionUpdate(meds, choices, newId, today)) {
      const set =
        op.kind === 'move'
          ? { prescriptionId: op.prescriptionId }
          : op.kind === 'endToday'
            ? { courseDays: op.courseDays }
            : { pausedAt: w.now };
      w.tx
        .update(medicines)
        .set({ ...set, ...w.meta() })
        .where(eq(medicines.id, op.medicineId))
        .run();
    }
    // The old revisit is done: the visit happened.
    const revisits = w.tx
      .select({ id: appointments.id })
      .from(appointments)
      .where(
        and(
          eq(appointments.prescriptionId, oldId),
          isNull(appointments.deletedAt),
          isNull(appointments.doneAt),
        ),
      )
      .all();
    for (const r of revisits) {
      w.tx
        .update(appointments)
        .set({ doneAt: w.now, ...w.meta() })
        .where(eq(appointments.id, r.id))
        .run();
    }
  });
  return newId;
}

export function contactsOf(list: readonly Contact[], ownerIds: readonly (string | null)[]) {
  const ids = new Set(ownerIds.filter(Boolean));
  return list.filter((c) => ids.has(c.ownerId));
}

// ---- emergency info ----------------------------------------------------------

export type EmergencyInput = {
  bloodGroup: string | null;
  allergies: string | null;
  contactName: string | null;
  contactPhone: string | null;
  notes: string | null;
};

/** One row per profile, id = profile id, so two phones edit the same row. */
export function saveEmergency(profileId: string, input: EmergencyInput) {
  const fields = {
    bloodGroup: blankToNull(input.bloodGroup),
    allergies: blankToNull(input.allergies),
    contactName: blankToNull(input.contactName),
    contactPhone: blankToNull(input.contactPhone),
    notes: blankToNull(input.notes),
  };
  write((w) => {
    const m = w.created();
    w.tx
      .insert(emergencyInfo)
      .values({ id: profileId, profileId, ...fields, ...m })
      .onConflictDoUpdate({
        target: emergencyInfo.id,
        set: {
          ...fields,
          updatedAt: m.updatedAt,
          updatedBy: m.updatedBy,
          localSeq: m.localSeq,
          deletedAt: null,
        },
      })
      .run();
  });
}

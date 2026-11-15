import { and, asc, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { normalizeName } from '@/domain/text';

import { db } from '../client';
import { useDbQuery } from '../live';
import { appointments, doctors, emergencyInfo } from '../schema';
import { write } from '../write';

export type Doctor = typeof doctors.$inferSelect;
export type Appointment = typeof appointments.$inferSelect;
export type EmergencyInfo = typeof emergencyInfo.$inferSelect;

const blankToNull = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);

export const readCare = {
  doctors: (profileId?: string): Doctor[] =>
    db
      .select()
      .from(doctors)
      .where(
        profileId
          ? and(eq(doctors.profileId, profileId), isNull(doctors.deletedAt))
          : isNull(doctors.deletedAt),
      )
      .orderBy(asc(doctors.name))
      .all(),
  appointments: (profileId?: string): Appointment[] =>
    db
      .select()
      .from(appointments)
      .where(
        profileId
          ? and(eq(appointments.profileId, profileId), isNull(appointments.deletedAt))
          : isNull(appointments.deletedAt),
      )
      .orderBy(asc(appointments.startsAt))
      .all(),
  emergency: (profileId: string): EmergencyInfo | undefined =>
    db
      .select()
      .from(emergencyInfo)
      .where(and(eq(emergencyInfo.id, profileId), isNull(emergencyInfo.deletedAt)))
      .get(),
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

export type DoctorInput = {
  profileId: string;
  name: string;
  specialty: string | null;
  phone: string | null;
  notes: string | null;
};

export function saveDoctor(input: DoctorInput, existingId?: string): string {
  const id = existingId ?? randomUUID();
  const fields = {
    name: normalizeName(input.name),
    specialty: blankToNull(input.specialty),
    phone: blankToNull(input.phone),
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
  });
  return id;
}

export function deleteDoctor(id: string) {
  write((w) => {
    w.tx.update(doctors).set(w.deleted()).where(eq(doctors.id, id)).run();
  });
}

export type AppointmentInput = {
  profileId: string;
  doctorId: string | null;
  startsAt: number;
  notes: string | null;
};

export function saveAppointment(input: AppointmentInput, existingId?: string): string {
  const id = existingId ?? randomUUID();
  const fields = {
    doctorId: input.doctorId,
    startsAt: input.startsAt,
    notes: blankToNull(input.notes),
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

export function deleteAppointment(id: string) {
  write((w) => {
    w.tx.update(appointments).set(w.deleted()).where(eq(appointments.id, id)).run();
  });
}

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

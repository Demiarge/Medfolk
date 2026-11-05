import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { DAY_SLOTS, type DaySlot, type ProfileColor } from '@/domain/constants';
import { profileSlotId } from '@/domain/dose';
import { normalizeName } from '@/domain/text';

import { db } from '../client';
import {
  medicines,
  medicineSlots,
  profileDevicePrefs,
  profiles,
  profileSlotTimes,
} from '../schema';
import { notifyDataWritten, write, type Writer } from '../write';

export type ProfileInput = {
  name: string;
  color: ProfileColor;
  slotMinutes: Record<DaySlot, number>;
};

function upsertSlotTime(w: Writer, profileId: string, slot: DaySlot, minuteOfDay: number) {
  const m = w.created();
  w.tx
    .insert(profileSlotTimes)
    .values({ id: profileSlotId(profileId, slot), profileId, slot, minuteOfDay, ...m })
    .onConflictDoUpdate({
      target: profileSlotTimes.id,
      set: {
        minuteOfDay,
        updatedAt: m.updatedAt,
        updatedBy: m.updatedBy,
        localSeq: m.localSeq,
        deletedAt: null,
      },
    })
    .run();
}

export function createProfile(input: ProfileInput): string {
  const id = randomUUID();
  write((w) => {
    const count = w.tx
      .select({ n: sql<number>`count(*)` })
      .from(profiles)
      .where(isNull(profiles.deletedAt))
      .get();
    w.tx
      .insert(profiles)
      .values({
        id,
        name: normalizeName(input.name),
        color: input.color,
        sortOrder: count?.n ?? 0,
        ...w.created(),
      })
      .run();
    for (const slot of DAY_SLOTS) upsertSlotTime(w, id, slot, input.slotMinutes[slot]);
    // Profiles made on this phone remind here by default.
    w.tx
      .insert(profileDevicePrefs)
      .values({ profileId: id, remindOnDevice: true })
      .onConflictDoNothing()
      .run();
  });
  return id;
}

export function updateProfile(id: string, patch: { name?: string; color?: ProfileColor }) {
  write((w) => {
    w.tx
      .update(profiles)
      .set({
        ...(patch.name != null ? { name: normalizeName(patch.name) } : {}),
        ...(patch.color != null ? { color: patch.color } : {}),
        ...w.meta(),
      })
      .where(eq(profiles.id, id))
      .run();
  });
}

export function setSlotTime(profileId: string, slot: DaySlot, minuteOfDay: number) {
  write((w) => upsertSlotTime(w, profileId, slot, minuteOfDay));
}

/** Soft-deletes the profile with its slot times and medicines. Logs and prices stay as history. */
export function deleteProfile(id: string) {
  write((w) => {
    w.tx.update(profiles).set(w.deleted()).where(eq(profiles.id, id)).run();
    const slotTimes = w.tx
      .select({ id: profileSlotTimes.id })
      .from(profileSlotTimes)
      .where(and(eq(profileSlotTimes.profileId, id), isNull(profileSlotTimes.deletedAt)))
      .all();
    for (const row of slotTimes) {
      w.tx.update(profileSlotTimes).set(w.deleted()).where(eq(profileSlotTimes.id, row.id)).run();
    }
    const meds = w.tx
      .select({ id: medicines.id })
      .from(medicines)
      .where(and(eq(medicines.profileId, id), isNull(medicines.deletedAt)))
      .all();
    for (const med of meds) {
      w.tx.update(medicines).set(w.deleted()).where(eq(medicines.id, med.id)).run();
    }
    if (meds.length) {
      const slots = w.tx
        .select({ id: medicineSlots.id })
        .from(medicineSlots)
        .where(
          and(
            inArray(
              medicineSlots.medicineId,
              meds.map((m) => m.id),
            ),
            isNull(medicineSlots.deletedAt),
          ),
        )
        .all();
      for (const slot of slots) {
        w.tx.update(medicineSlots).set(w.deleted()).where(eq(medicineSlots.id, slot.id)).run();
      }
    }
  });
}

export function setRemindOnDevice(profileId: string, on: boolean) {
  db.insert(profileDevicePrefs)
    .values({ profileId, remindOnDevice: on })
    .onConflictDoUpdate({ target: profileDevicePrefs.profileId, set: { remindOnDevice: on } })
    .run();
  notifyDataWritten();
}

import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { DAY_SLOTS, type DaySlot } from '@/domain/constants';
import { profileSlotId } from '@/domain/dose';
import { normalizeName, uniqueName } from '@/domain/text';

import { db } from '../client';
import { read } from '../queries';
import {
  appointments,
  doctors,
  emergencyInfo,
  medicines,
  medicineSlots,
  profileDevicePrefs,
  profiles,
  profileSlotTimes,
} from '../schema';
import { notifyDataWritten, write, type Writer } from '../write';

export type ProfileInput = {
  name: string;
  /** The picture other phones start with when this profile is shared. */
  emoji: string;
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
        // Colors are no longer shown; the column stays for older rows.
        color: 'sky',
        emoji: input.emoji,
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

/** Names and pictures are this phone's own once a profile exists; they never sync. */
export function updateProfile(id: string, patch: { name?: string }) {
  if (patch.name != null) setLocalName(id, normalizeName(patch.name));
}

/**
 * This phone's own picture for a profile. Returns the old local photo file (if any) so the
 * caller can delete it.
 */
export function setLocalAvatar(
  profileId: string,
  avatar: { emoji: string } | { photo: string },
): string | null {
  const old = db
    .select({ localPhoto: profileDevicePrefs.localPhoto })
    .from(profileDevicePrefs)
    .where(eq(profileDevicePrefs.profileId, profileId))
    .get()?.localPhoto;
  const set =
    'emoji' in avatar
      ? { localEmoji: avatar.emoji, localPhoto: null }
      : { localEmoji: null, localPhoto: avatar.photo };
  db.insert(profileDevicePrefs)
    .values({ profileId, ...set })
    .onConflictDoUpdate({ target: profileDevicePrefs.profileId, set })
    .run();
  notifyDataWritten();
  return old && old !== ('photo' in avatar ? avatar.photo : null) ? old : null;
}

export function setLocalName(profileId: string, localName: string | null) {
  db.insert(profileDevicePrefs)
    .values({ profileId, localName })
    .onConflictDoUpdate({ target: profileDevicePrefs.profileId, set: { localName } })
    .run();
  notifyDataWritten();
}

/**
 * A profile that just arrived from another phone gets "Name 2" here if this phone already
 * has a profile with that name. The person can rename it; that stays on this phone.
 */
export function dedupeReceivedProfile(profileId: string) {
  const all = read.profiles();
  const me = all.find((p) => p.id === profileId);
  if (!me) return;
  const others = all.filter((p) => p.id !== profileId).map((p) => p.name);
  const name = uniqueName(me.name, others);
  if (name !== me.name) setLocalName(profileId, name);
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
    for (const table of [doctors, appointments, emergencyInfo]) {
      const rows = w.tx
        .select({ id: table.id })
        .from(table)
        .where(and(eq(table.profileId, id), isNull(table.deletedAt)))
        .all();
      for (const row of rows) w.tx.update(table).set(w.deleted()).where(eq(table.id, row.id)).run();
    }
  });
}

/** Device-only switches for one profile, created on first change. */
export function setDevicePref(
  profileId: string,
  key: 'missedDoseAlerts' | 'calendarExport' | 'calendarAlerts',
  on: boolean,
) {
  db.insert(profileDevicePrefs)
    .values({ profileId, [key]: on })
    .onConflictDoUpdate({ target: profileDevicePrefs.profileId, set: { [key]: on } })
    .run();
  notifyDataWritten();
}

export function setRemindOnDevice(profileId: string, on: boolean) {
  db.insert(profileDevicePrefs)
    .values({ profileId, remindOnDevice: on })
    .onConflictDoUpdate({ target: profileDevicePrefs.profileId, set: { remindOnDevice: on } })
    .run();
  notifyDataWritten();
}

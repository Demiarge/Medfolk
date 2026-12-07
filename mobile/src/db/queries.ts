import { and, asc, desc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';

import { resolveAvatar, type Avatar } from '@/domain/avatars';
import type { DaySlot } from '@/domain/constants';
import type { SlotTimes } from '@/domain/schedule';

import { db } from './client';
import { useDbQuery } from './live';
import {
  appointments,
  doseLogs,
  medicines,
  medicineSlots,
  pharmacies,
  photos,
  priceEntries,
  profileDevicePrefs,
  profiles,
  profileSlotTimes,
} from './schema';

/** `name` and `avatar` are what this phone shows (its own choice, else the shared one). */
export type Profile = typeof profiles.$inferSelect & { avatar: Avatar };
export type Medicine = typeof medicines.$inferSelect;
export type MedicineSlot = typeof medicineSlots.$inferSelect;
export type DoseLog = typeof doseLogs.$inferSelect;
export type PriceEntry = typeof priceEntries.$inferSelect;
export type Pharmacy = typeof pharmacies.$inferSelect;
export type Photo = typeof photos.$inferSelect;
export type DevicePrefs = typeof profileDevicePrefs.$inferSelect;
export type Appointment = typeof appointments.$inferSelect;

// Plain reads, shared by the hooks and by non-React code (reminders, background task).

export const read = {
  /** Live profiles; `name` is this phone's name for each (see `localName`). */
  profiles: (): Profile[] => {
    const local = new Map(
      db
        .select()
        .from(profileDevicePrefs)
        .all()
        .map((p) => [p.profileId, p]),
    );
    const sharedPhotos = new Map(
      db
        .select({ ownerId: photos.ownerId, fileName: photos.fileName })
        .from(photos)
        .where(and(eq(photos.ownerType, 'avatar'), isNull(photos.deletedAt)))
        .all()
        .map((p) => [p.ownerId, p.fileName]),
    );
    return db
      .select()
      .from(profiles)
      .where(isNull(profiles.deletedAt))
      .orderBy(asc(profiles.sortOrder), asc(profiles.createdAt))
      .all()
      .map((p) => {
        const mine = local.get(p.id);
        return {
          ...p,
          name: mine?.localName || p.name,
          avatar: resolveAvatar({
            localPhoto: mine?.localPhoto,
            localEmoji: mine?.localEmoji,
            sharedPhoto: sharedPhotos.get(p.id),
            emoji: p.emoji,
          }),
        };
      });
  },

  slotTimes: (): SlotTimes => {
    const rows = db.select().from(profileSlotTimes).where(isNull(profileSlotTimes.deletedAt)).all();
    const map: SlotTimes = {};
    for (const row of rows) {
      (map[row.profileId] ??= {})[row.slot as DaySlot] = row.minuteOfDay;
    }
    return map;
  },

  medicines: (): Medicine[] =>
    db
      .select()
      .from(medicines)
      .where(isNull(medicines.deletedAt))
      .orderBy(asc(medicines.name))
      .all(),

  medicine: (id: string): Medicine | undefined =>
    db.select().from(medicines).where(eq(medicines.id, id)).get(),

  slots: (): MedicineSlot[] =>
    db.select().from(medicineSlots).where(isNull(medicineSlots.deletedAt)).all(),

  logsOn: (date: string): DoseLog[] =>
    db
      .select()
      .from(doseLogs)
      .where(and(eq(doseLogs.scheduledDate, date), isNull(doseLogs.deletedAt)))
      .all(),

  logsFrom: (date: string): DoseLog[] =>
    db
      .select()
      .from(doseLogs)
      .where(and(sql`${doseLogs.scheduledDate} >= ${date}`, isNull(doseLogs.deletedAt)))
      .all(),

  logsBetween: (from: string, to: string): DoseLog[] =>
    db
      .select()
      .from(doseLogs)
      .where(
        and(
          sql`${doseLogs.scheduledDate} >= ${from}`,
          sql`${doseLogs.scheduledDate} <= ${to}`,
          isNull(doseLogs.deletedAt),
        ),
      )
      .all(),

  appointmentsBetween: (fromMs: number, toMs: number): Appointment[] =>
    db
      .select()
      .from(appointments)
      .where(
        and(
          sql`${appointments.startsAt} >= ${fromMs}`,
          sql`${appointments.startsAt} < ${toMs}`,
          isNull(appointments.deletedAt),
        ),
      )
      .orderBy(asc(appointments.startsAt))
      .all(),

  devicePrefs: (): DevicePrefs[] => db.select().from(profileDevicePrefs).all(),
};

export function useProfiles(): Profile[] {
  return useDbQuery([profiles, profileDevicePrefs, photos], read.profiles);
}

export function useSlotTimes(): SlotTimes {
  return useDbQuery([profileSlotTimes], read.slotTimes);
}

export function useMedicines(): Medicine[] {
  return useDbQuery([medicines], read.medicines);
}

export function useMedicine(id: string): Medicine | undefined {
  return useDbQuery([medicines], () => read.medicine(id), id);
}

export function useSlots(): MedicineSlot[] {
  return useDbQuery([medicineSlots], read.slots);
}

export function useLogsOn(date: string): DoseLog[] {
  return useDbQuery([doseLogs], () => read.logsOn(date), date);
}

export function useLogsBetween(from: string, to: string): DoseLog[] {
  return useDbQuery([doseLogs], () => read.logsBetween(from, to), `${from}|${to}`);
}

export function useAppointmentsBetween(fromMs: number, toMs: number): Appointment[] {
  return useDbQuery(
    [appointments],
    () => read.appointmentsBetween(fromMs, toMs),
    `${fromMs}|${toMs}`,
  );
}

export function useAllPrices(): PriceEntry[] {
  return useDbQuery([priceEntries], () =>
    db.select().from(priceEntries).where(isNull(priceEntries.deletedAt)).all(),
  );
}

export function useDevicePrefs(): Map<string, DevicePrefs> {
  return useDbQuery(
    [profileDevicePrefs],
    () => new Map(read.devicePrefs().map((p) => [p.profileId, p])),
  );
}

/** Latest "Take one" per as-needed medicine. */
export function useAsNeededLastTaken(): Map<string, { id: string; takenAt: number }> {
  return useDbQuery([doseLogs], () => {
    const rows = db
      .select({ id: doseLogs.id, medicineId: doseLogs.medicineId, takenAt: doseLogs.takenAt })
      .from(doseLogs)
      .where(
        and(isNull(doseLogs.slotKey), eq(doseLogs.status, 'taken'), isNull(doseLogs.deletedAt)),
      )
      .orderBy(asc(doseLogs.takenAt))
      .all();
    const map = new Map<string, { id: string; takenAt: number }>();
    for (const row of rows) {
      if (row.takenAt != null) map.set(row.medicineId, { id: row.id, takenAt: row.takenAt });
    }
    return map;
  });
}

export type StockTotals = { added: number; taken: number };

/** Purchases and taken doses since each medicine's hand count. */
export function readStockTotals(): Map<string, StockTotals> {
  const taken = db
    .select({ medicineId: doseLogs.medicineId, total: sql<number>`sum(${doseLogs.amount})` })
    .from(doseLogs)
    .innerJoin(medicines, eq(medicines.id, doseLogs.medicineId))
    .where(
      and(
        eq(doseLogs.status, 'taken'),
        isNull(doseLogs.deletedAt),
        isNotNull(medicines.stockCountedAt),
        gt(doseLogs.takenAt, medicines.stockCountedAt),
      ),
    )
    .groupBy(doseLogs.medicineId)
    .all();
  const added = db
    .select({
      medicineId: priceEntries.medicineId,
      total: sql<number>`sum(${priceEntries.stockAdded})`,
    })
    .from(priceEntries)
    .innerJoin(medicines, eq(medicines.id, priceEntries.medicineId))
    .where(
      and(
        isNull(priceEntries.deletedAt),
        isNotNull(medicines.stockCountedAt),
        gt(priceEntries.createdAt, medicines.stockCountedAt),
      ),
    )
    .groupBy(priceEntries.medicineId)
    .all();
  const map = new Map<string, StockTotals>();
  for (const row of taken) map.set(row.medicineId, { added: 0, taken: row.total ?? 0 });
  for (const row of added) {
    const entry = map.get(row.medicineId) ?? { added: 0, taken: 0 };
    entry.added = row.total ?? 0;
    map.set(row.medicineId, entry);
  }
  return map;
}

export function useStockTotals(): Map<string, StockTotals> {
  return useDbQuery([medicines, doseLogs, priceEntries], readStockTotals);
}

export function usePrices(medicineId: string): PriceEntry[] {
  return useDbQuery(
    [priceEntries],
    () =>
      db
        .select()
        .from(priceEntries)
        .where(and(eq(priceEntries.medicineId, medicineId), isNull(priceEntries.deletedAt)))
        .orderBy(desc(priceEntries.purchasedOn), desc(priceEntries.createdAt))
        .all(),
    medicineId,
  );
}

export function usePharmacies(): Pharmacy[] {
  return useDbQuery([pharmacies], () =>
    db
      .select()
      .from(pharmacies)
      .where(isNull(pharmacies.deletedAt))
      .orderBy(desc(pharmacies.updatedAt))
      .all(),
  );
}

export function usePhotos(ownerId: string): Photo[] {
  return useDbQuery(
    [photos],
    () =>
      db
        .select()
        .from(photos)
        .where(and(eq(photos.ownerId, ownerId), isNull(photos.deletedAt)))
        .orderBy(asc(photos.sortOrder), asc(photos.createdAt))
        .all(),
    ownerId,
  );
}

/** First photo of every medicine, for dose cards and lists. */
export function useFirstPhotos(): Map<string, Photo> {
  return useDbQuery([photos], () => {
    const rows = db
      .select()
      .from(photos)
      .where(and(eq(photos.ownerType, 'medicine'), isNull(photos.deletedAt)))
      .orderBy(desc(photos.sortOrder), desc(photos.createdAt))
      .all();
    // Ordered last-first, so the final write per owner is its first photo.
    return new Map(rows.map((p) => [p.ownerId, p]));
  });
}

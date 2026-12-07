import { eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import type { DoseLogStatus } from '@/domain/constants';
import type { ScheduledDose } from '@/domain/schedule';

import { doseLogs } from '../schema';
import { write, type Writer } from '../write';

function upsertDose(w: Writer, dose: ScheduledDose, status: DoseLogStatus) {
  const m = w.created();
  const takenAt = status === 'taken' ? w.now : null;
  w.tx
    .insert(doseLogs)
    .values({
      id: dose.id,
      medicineId: dose.medicineId,
      profileId: dose.profileId,
      slotKey: dose.slotKey,
      scheduledDate: dose.date,
      scheduledMinute: dose.minuteOfDay,
      status,
      amount: dose.amount,
      takenAt,
      ...m,
    })
    .onConflictDoUpdate({
      target: doseLogs.id,
      set: {
        status,
        amount: dose.amount,
        takenAt,
        updatedAt: m.updatedAt,
        updatedBy: m.updatedBy,
        localSeq: m.localSeq,
        deletedAt: null,
      },
    })
    .run();
}

export function markDose(dose: ScheduledDose, status: DoseLogStatus) {
  write((w) => upsertDose(w, dose, status));
}

/** "All taken" from a reminder: leaves doses that already have a live log alone. */
export function markDosesTaken(doses: readonly ScheduledDose[]): number {
  if (!doses.length) return 0;
  return write((w) => {
    const existing = w.tx
      .select({ id: doseLogs.id, deletedAt: doseLogs.deletedAt })
      .from(doseLogs)
      .where(
        inArray(
          doseLogs.id,
          doses.map((d) => d.id),
        ),
      )
      .all();
    const live = new Set(existing.filter((r) => r.deletedAt == null).map((r) => r.id));
    let marked = 0;
    for (const dose of doses) {
      if (live.has(dose.id)) continue;
      upsertDose(w, dose, 'taken');
      marked++;
    }
    return marked;
  });
}

export function undoDose(id: string) {
  write((w) => {
    w.tx.update(doseLogs).set(w.deleted()).where(eq(doseLogs.id, id)).run();
  });
}

export function takeAsNeeded(medicineId: string, profileId: string, amount: number): string {
  const id = randomUUID();
  write((w) => {
    w.tx
      .insert(doseLogs)
      .values({
        id,
        medicineId,
        profileId,
        slotKey: null,
        scheduledDate: null,
        scheduledMinute: null,
        status: 'taken',
        amount,
        takenAt: w.now,
        ...w.created(),
      })
      .run();
  });
  return id;
}

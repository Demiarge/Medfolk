import { and, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import {
  DAY_SLOTS,
  type DaySlot,
  type DoseUnit,
  type MealTiming,
  type MedicineType,
} from '@/domain/constants';
import { fixedSlotId, roundQty } from '@/domain/dose';
import { normalizeName } from '@/domain/text';

import { medicines, medicineSlots } from '../schema';
import { write, type Writer } from '../write';

export type CustomSlotInput = { id?: string; minuteOfDay: number; amount: number };

export type MedicineInput = {
  profileId: string;
  name: string;
  type: MedicineType;
  strength: string | null;
  notes: string | null;
  doseUnit: DoseUnit;
  mealTiming: MealTiming;
  asNeeded: boolean;
  asNeededAmount: number;
  courseStartDate: string;
  courseDays: number | null;
  fixed: Record<DaySlot, number>;
  custom: CustomSlotInput[];
  /** Set for "Times a day": how many evenly spaced times the custom slots were made from. */
  timesPerDay: number | null;
  /** undefined = leave stock as it is; null = stop tracking. */
  stockQty?: number | null;
  /** undefined = leave the link as it is. */
  prescriptionId?: string | null;
};

type SlotRow = typeof medicineSlots.$inferSelect;

function reconcileSlots(w: Writer, medicineId: string, input: MedicineInput) {
  const existing = w.tx
    .select()
    .from(medicineSlots)
    .where(eq(medicineSlots.medicineId, medicineId))
    .all();
  const byId = new Map<string, SlotRow>(existing.map((s) => [s.id, s]));

  const keep = (
    id: string,
    values: { slot: SlotRow['slot']; minuteOfDay: number | null; amount: number },
  ) => {
    const current = byId.get(id);
    if (!current) {
      w.tx
        .insert(medicineSlots)
        .values({ id, medicineId, profileId: input.profileId, ...values, ...w.created() })
        .run();
      return;
    }
    const unchanged =
      current.deletedAt == null &&
      current.amount === values.amount &&
      current.minuteOfDay === values.minuteOfDay;
    if (!unchanged) {
      w.tx
        .update(medicineSlots)
        .set({ ...values, profileId: input.profileId, ...w.meta(), deletedAt: null })
        .where(eq(medicineSlots.id, id))
        .run();
    }
  };
  const drop = (id: string) => {
    const current = byId.get(id);
    if (current && current.deletedAt == null) {
      w.tx.update(medicineSlots).set(w.deleted()).where(eq(medicineSlots.id, id)).run();
    }
  };

  for (const slot of DAY_SLOTS) {
    const id = fixedSlotId(medicineId, slot);
    const amount = roundQty(input.fixed[slot]);
    if (!input.asNeeded && amount > 0) keep(id, { slot, minuteOfDay: null, amount });
    else drop(id);
  }

  const wanted = new Set<string>();
  if (!input.asNeeded) {
    for (const custom of input.custom) {
      if (custom.amount <= 0) continue;
      const id = custom.id ?? randomUUID();
      wanted.add(id);
      keep(id, {
        slot: 'custom',
        minuteOfDay: custom.minuteOfDay,
        amount: roundQty(custom.amount),
      });
    }
  }
  for (const row of existing) {
    if (row.slot === 'custom' && !wanted.has(row.id)) drop(row.id);
  }
}

export function saveMedicine(input: MedicineInput, existingId?: string): string {
  const id = existingId ?? randomUUID();
  write((w) => {
    const fields = {
      name: normalizeName(input.name),
      type: input.type,
      strength: input.strength?.trim() || null,
      notes: input.notes?.trim() || null,
      doseUnit: input.doseUnit,
      mealTiming: input.mealTiming,
      asNeeded: input.asNeeded,
      asNeededAmount: input.asNeededAmount,
      timesPerDay: input.asNeeded ? null : input.timesPerDay,
      courseStartDate: input.courseStartDate,
      courseDays: input.courseDays,
      ...(input.prescriptionId !== undefined ? { prescriptionId: input.prescriptionId } : {}),
      ...(input.stockQty !== undefined
        ? { stockQty: input.stockQty, stockCountedAt: input.stockQty == null ? null : w.now }
        : {}),
    };
    if (existingId) {
      w.tx
        .update(medicines)
        .set({ ...fields, ...w.meta() })
        .where(eq(medicines.id, id))
        .run();
    } else {
      w.tx
        .insert(medicines)
        .values({ id, profileId: input.profileId, ...fields, ...w.created() })
        .run();
    }
    reconcileSlots(w, id, input);
  });
  return id;
}

export function setPaused(id: string, paused: boolean) {
  write((w) => {
    w.tx
      .update(medicines)
      .set({ pausedAt: paused ? w.now : null, ...w.meta() })
      .where(eq(medicines.id, id))
      .run();
  });
}

export function setStockCount(id: string, qty: number | null) {
  write((w) => {
    w.tx
      .update(medicines)
      .set({ stockQty: qty, stockCountedAt: qty == null ? null : w.now, ...w.meta() })
      .where(eq(medicines.id, id))
      .run();
  });
}

export function deleteMedicine(id: string) {
  write((w) => {
    w.tx.update(medicines).set(w.deleted()).where(eq(medicines.id, id)).run();
    const slots = w.tx
      .select({ id: medicineSlots.id })
      .from(medicineSlots)
      .where(and(eq(medicineSlots.medicineId, id), isNull(medicineSlots.deletedAt)))
      .all();
    for (const slot of slots) {
      w.tx.update(medicineSlots).set(w.deleted()).where(eq(medicineSlots.id, slot.id)).run();
    }
  });
}

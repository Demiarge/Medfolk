import {
  DAY_SLOTS,
  DEFAULT_SLOT_MINUTES,
  type DaySlot,
  type DoseLogStatus,
  type MedicineSlotKind,
} from './constants';
import { isCourseActiveOn } from './course';
import { atLocal, type LocalDate } from './dates';
import { doseId } from './dose';

export type ScheduleMedicine = {
  id: string;
  profileId: string;
  asNeeded: boolean;
  courseStartDate: LocalDate;
  courseDays: number | null;
  pausedAt: number | null;
  deletedAt: number | null;
  createdAt: number;
};

export type ScheduleSlot = {
  id: string;
  medicineId: string;
  slot: MedicineSlotKind;
  minuteOfDay: number | null;
  amount: number;
  deletedAt: number | null;
};

/** profileId -> fixed slot -> minute of day */
export type SlotTimes = Record<string, Partial<Record<DaySlot, number>>>;

export type ScheduledDose = {
  id: string;
  medicineId: string;
  profileId: string;
  date: LocalDate;
  /** 'morning' | 'noon' | 'night' | custom slot id */
  slotKey: string;
  fixedSlot: DaySlot | null;
  minuteOfDay: number;
  amount: number;
  at: number;
};

export function slotMinute(slotTimes: SlotTimes, profileId: string, slot: DaySlot): number {
  return slotTimes[profileId]?.[slot] ?? DEFAULT_SLOT_MINUTES[slot];
}

export function dosesForDate(
  date: LocalDate,
  medicines: readonly ScheduleMedicine[],
  slots: readonly ScheduleSlot[],
  slotTimes: SlotTimes,
): ScheduledDose[] {
  const byMedicine = new Map<string, ScheduleSlot[]>();
  for (const slot of slots) {
    if (slot.deletedAt != null || slot.amount <= 0) continue;
    const list = byMedicine.get(slot.medicineId) ?? [];
    list.push(slot);
    byMedicine.set(slot.medicineId, list);
  }

  const doses: ScheduledDose[] = [];
  for (const med of medicines) {
    if (med.deletedAt != null || med.asNeeded) continue;
    if (!isCourseActiveOn({ startDate: med.courseStartDate, days: med.courseDays }, date)) continue;

    for (const slot of byMedicine.get(med.id) ?? []) {
      const fixedSlot = (DAY_SLOTS as readonly string[]).includes(slot.slot)
        ? (slot.slot as DaySlot)
        : null;
      const minute = fixedSlot
        ? slotMinute(slotTimes, med.profileId, fixedSlot)
        : (slot.minuteOfDay ?? 0);
      const at = atLocal(date, minute);
      // Nothing before the medicine was added, and nothing after it was paused.
      if (at < med.createdAt) continue;
      if (med.pausedAt != null && at >= med.pausedAt) continue;
      const slotKey = fixedSlot ?? slot.id;
      doses.push({
        id: doseId(med.id, date, slotKey),
        medicineId: med.id,
        profileId: med.profileId,
        date,
        slotKey,
        fixedSlot,
        minuteOfDay: minute,
        amount: slot.amount,
        at,
      });
    }
  }
  return doses.sort((a, b) => a.at - b.at || a.profileId.localeCompare(b.profileId));
}

export type DoseState = 'upcoming' | 'due' | 'missed' | 'taken' | 'skipped';

export type DoseLogLike = { status: DoseLogStatus; deletedAt: number | null };

export function doseState(
  at: number,
  log: DoseLogLike | undefined,
  now: number,
  missedAfterMs: number,
): DoseState {
  if (log && log.deletedAt == null) return log.status;
  if (now < at) return 'upcoming';
  if (now < at + missedAfterMs) return 'due';
  return 'missed';
}

import { addDays, type LocalDate } from './dates';
import {
  dosesForDate,
  type ScheduledDose,
  type ScheduleMedicine,
  type ScheduleSlot,
  type SlotTimes,
} from './schedule';

export type PlannedReminder = {
  /** Also the notification identifier, so rescheduling replaces instead of duplicating. */
  key: string;
  at: number;
  profileId: string;
  date: LocalDate;
  minuteOfDay: number;
  doses: ScheduledDose[];
};

export function reminderKey(profileId: string, date: LocalDate, minuteOfDay: number): string {
  return `${profileId}|${date}|${minuteOfDay}`;
}

export type PlanInput = {
  now: number;
  today: LocalDate;
  days: number;
  /** Profiles with "Remind on this phone" on. */
  profileIds: ReadonlySet<string>;
  medicines: readonly ScheduleMedicine[];
  slots: readonly ScheduleSlot[];
  slotTimes: SlotTimes;
  /** Dose ids that already have a live taken/skipped log. */
  logged: ReadonlySet<string>;
};

/** One reminder per profile per time, for doses still open, from now to `days` ahead. */
export function planReminders(input: PlanInput): PlannedReminder[] {
  const groups = new Map<string, PlannedReminder>();
  for (let i = 0; i < input.days; i++) {
    const date = addDays(input.today, i);
    for (const dose of dosesForDate(date, input.medicines, input.slots, input.slotTimes)) {
      if (!input.profileIds.has(dose.profileId)) continue;
      if (dose.at <= input.now || input.logged.has(dose.id)) continue;
      const key = reminderKey(dose.profileId, date, dose.minuteOfDay);
      const group = groups.get(key) ?? {
        key,
        at: dose.at,
        profileId: dose.profileId,
        date,
        minuteOfDay: dose.minuteOfDay,
        doses: [],
      };
      group.doses.push(dose);
      groups.set(key, group);
    }
  }
  return [...groups.values()].sort((a, b) => a.at - b.at);
}

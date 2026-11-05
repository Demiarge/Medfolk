import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications';

import { DEFAULT_SLOT_MINUTES } from '@/domain/constants';
import { todayLocal } from '@/domain/dates';
import { planReminders, type PlannedReminder } from '@/domain/reminders';
import { dosesForDate, type ScheduledDose } from '@/domain/schedule';
import { read, type Medicine } from '@/db/queries';
import { markDosesTaken } from '@/db/repos/doses';
import { loadSettings } from '@/db/settings';
import { formatMinute, medicineTitle, phoneUses24h } from '@/format';
import { strings } from '@/strings';

// Channel settings can't change after creation; a new id is the only way to fix one.
export const CHANNEL_ID = 'dose_reminders';
const OLD_CHANNEL_IDS = ['reminders'];
// No ':' or '-' in category ids (expo-notifications restriction).
export const CATEGORY_ID = 'dose';
export const ACTION_ALL_TAKEN = 'all_taken';
export const ACTION_SNOOZE = 'snooze';

// 7 days so reminders keep coming even if nobody opens the app for a while.
const DAYS_AHEAD = 7;
const SNOOZE_PREFIX = 'snooze|';

type ReminderData = {
  kind: 'dose';
  key: string;
  profileId: string;
  date: string;
  minute: number;
};

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export async function setupNotifications(snoozeMinutes: number): Promise<void> {
  for (const id of OLD_CHANNEL_IDS) await Notifications.deleteNotificationChannelAsync(id);
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: strings.reminders.channelName,
    description: strings.reminders.channelDescription,
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 300, 200, 300],
    lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
    // no `sound`: it names a bundled file; leaving it out uses the phone's notification sound
  });
  await Notifications.setNotificationCategoryAsync(CATEGORY_ID, [
    {
      identifier: ACTION_ALL_TAKEN,
      buttonTitle: strings.reminders.allTaken,
      options: { opensAppToForeground: false },
    },
    {
      identifier: ACTION_SNOOZE,
      buttonTitle: strings.reminders.snooze(snoozeMinutes),
      options: { opensAppToForeground: false },
    },
  ]);
}

export async function notificationsGranted(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted;
}

/** Asks only if Android still allows asking. */
export async function requestNotifications(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

export async function exactAlarmsAllowed(): Promise<boolean> {
  return (await Notifications.getExactAlarmPermissionsAsync()).granted;
}

/** Opens the system screen. If the user changes it, Android restarts the app. */
export async function requestExactAlarms(): Promise<void> {
  await Notifications.requestExactAlarmPermissionsAsync();
}

function reminderContent(
  reminder: PlannedReminder,
  profileName: string,
  medicines: Map<string, Medicine>,
  h24: boolean,
): Notifications.NotificationContentInput {
  const items = reminder.doses.map((dose) => {
    const med = medicines.get(dose.medicineId);
    if (!med) return '';
    return strings.reminders.item(medicineTitle(med), strings.mealShort[med.mealTiming]);
  });
  const data: ReminderData = {
    kind: 'dose',
    key: reminder.key,
    profileId: reminder.profileId,
    date: reminder.date,
    minute: reminder.minuteOfDay,
  };
  return {
    title: strings.reminders.title(profileName, formatMinute(reminder.minuteOfDay, h24)),
    body: items.filter(Boolean).join(', '),
    data,
    categoryIdentifier: CATEGORY_ID,
    priority: Notifications.AndroidNotificationPriority.HIGH,
  };
}

function trigger(at: number): Notifications.DateTriggerInput {
  return {
    type: Notifications.SchedulableTriggerInputTypes.DATE,
    date: at,
    channelId: CHANNEL_ID,
    // setAlarmClock(): OEM battery savers (Xiaomi included) don't delay these.
    // Needs the exact-alarm permission; without it Android delivers late.
    delivery: 'alarmClock',
  };
}

function loggedIds(): Set<string> {
  return new Set(read.logsFrom(todayLocal()).map((log) => log.id));
}

let refreshing: Promise<void> | null = null;
let again = false;

/** Rebuilds the scheduled reminders from the database. Calls coalesce. */
export function refreshReminders(): Promise<void> {
  if (refreshing) {
    again = true;
    return refreshing;
  }
  refreshing = (async () => {
    try {
      do {
        again = false;
        await rebuild();
      } while (again);
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function rebuild(): Promise<void> {
  const now = Date.now();
  const profiles = read.profiles();
  const enabled = new Set(
    read
      .devicePrefs()
      .filter((p) => p.remindOnDevice)
      .map((p) => p.profileId),
  );
  const medicines = read.medicines();
  const plan = planReminders({
    now,
    today: todayLocal(now),
    days: DAYS_AHEAD,
    profileIds: enabled,
    medicines,
    slots: read.slots(),
    slotTimes: read.slotTimes(),
    logged: loggedIds(),
  });

  const wanted = new Set(plan.map((r) => r.key));
  const logged = loggedIds();
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  for (const request of scheduled) {
    const snooze = request.identifier.startsWith(SNOOZE_PREFIX);
    const stale = snooze
      ? isDone(readData(request.content), logged)
      : !wanted.has(request.identifier);
    if (stale) await Notifications.cancelScheduledNotificationAsync(request.identifier);
  }

  const h24 = phoneUses24h();
  const names = new Map(profiles.map((p) => [p.id, p.name]));
  const byId = new Map(medicines.map((m) => [m.id, m]));
  for (const reminder of plan) {
    const name = names.get(reminder.profileId);
    if (!name) continue;
    await Notifications.scheduleNotificationAsync({
      identifier: reminder.key,
      content: reminderContent(reminder, name, byId, h24),
      trigger: trigger(reminder.at),
    });
  }

  await dismissFinished();
}

/** Takes reminders out of the tray once every dose in them is marked. */
async function dismissFinished(): Promise<void> {
  const presented = await Notifications.getPresentedNotificationsAsync();
  if (!presented.length) return;
  const logged = loggedIds();
  for (const n of presented) {
    if (isDone(readData(n.request.content), logged)) {
      await Notifications.dismissNotificationAsync(n.request.identifier);
    }
  }
}

function isDone(data: ReminderData | null, logged: ReadonlySet<string>): boolean {
  return data != null && dosesFor(data).every((d) => logged.has(d.id));
}

function dosesFor(data: ReminderData): ScheduledDose[] {
  return dosesForDate(data.date, read.medicines(), read.slots(), read.slotTimes()).filter(
    (d) => d.profileId === data.profileId && d.minuteOfDay === data.minute,
  );
}

/** Content data may arrive as an object or, from the background task, as a JSON string. */
function readData(content: unknown): ReminderData | null {
  if (!content || typeof content !== 'object') return null;
  const c = content as { data?: unknown; dataString?: unknown };
  let data: unknown = c.data;
  if ((!data || typeof data !== 'object') && typeof c.dataString === 'string') {
    try {
      data = JSON.parse(c.dataString);
    } catch {
      return null;
    }
  }
  const d = data as Partial<ReminderData> | undefined;
  if (d?.kind !== 'dose' || typeof d.profileId !== 'string' || typeof d.date !== 'string') {
    return null;
  }
  return {
    kind: 'dose',
    key: String(d.key ?? ''),
    profileId: d.profileId,
    date: d.date,
    minute: Number(d.minute ?? DEFAULT_SLOT_MINUTES.morning),
  };
}

type ResponseLike = {
  actionIdentifier: string;
  notification: { request: { identifier: string; content: unknown } };
};

export function reminderProfileId(response: ResponseLike): string | null {
  return readData(response.notification.request.content)?.profileId ?? null;
}

/**
 * Handles "All taken" and "Snooze". Runs from the in-app listener and from the
 * background task, possibly both for one tap, so it must be safe to repeat.
 */
export async function handleReminderAction(response: ResponseLike): Promise<void> {
  const { actionIdentifier } = response;
  if (actionIdentifier !== ACTION_ALL_TAKEN && actionIdentifier !== ACTION_SNOOZE) return;
  const request = response.notification.request;
  const data = readData(request.content);
  if (!data) return;

  if (actionIdentifier === ACTION_ALL_TAKEN) {
    markDosesTaken(dosesFor(data));
    await Notifications.dismissNotificationAsync(request.identifier);
  } else {
    const { snoozeMinutes } = await loadSettings();
    const content = request.content as { title?: string; body?: string };
    await Notifications.dismissNotificationAsync(request.identifier);
    await Notifications.scheduleNotificationAsync({
      identifier: `${SNOOZE_PREFIX}${data.key}`,
      content: {
        title: content.title ?? '',
        body: content.body ?? '',
        data,
        categoryIdentifier: CATEGORY_ID,
        priority: Notifications.AndroidNotificationPriority.HIGH,
      },
      trigger: trigger(Date.now() + snoozeMinutes * 60_000),
    });
  }
  await refreshReminders();
}

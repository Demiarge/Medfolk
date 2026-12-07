import { eq } from 'drizzle-orm';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';

import { missedToAlert, parseSent, pruneSent } from '@/domain/alerts';
import { addDays, todayLocal } from '@/domain/dates';
import { dosesForDate, doseState } from '@/domain/schedule';
import { db } from '@/db/client';
import { read } from '@/db/queries';
import { appSettings } from '@/db/schema';
import { formatMinute, medicineTitle, phoneUses24h } from '@/format';
import { useSettingsStore } from '@/state/settings-store';
import { strings } from '@/strings';

const HOUR = 60 * 60 * 1000;
const WINDOW_MS = 12 * HOUR;
const SENT_KEY = 'alerts.sent';
const CHANNEL_ID = 'missed_doses';
// A phone that was away for a while shouldn't get a wall of notifications.
const MAX_PER_CHECK = 5;

/** After a sync: tell this phone about doses other phones should have marked but didn't. */
export async function checkMissedAlerts(now = Date.now()): Promise<void> {
  const enabled = new Set(
    read
      .devicePrefs()
      .filter((p) => p.missedDoseAlerts)
      .map((p) => p.profileId),
  );
  if (enabled.size === 0) return;

  const names = new Map(read.profiles().map((p) => [p.id, p.name]));
  const medicines = read.medicines().filter((m) => enabled.has(m.profileId));
  const medById = new Map(medicines.map((m) => [m.id, m]));
  const slots = read.slots();
  const slotTimes = read.slotTimes();
  const missedAfter = useSettingsStore.getState().settings.missedThresholdHours * HOUR;
  const today = todayLocal(now);

  const doses = [addDays(today, -1), today].flatMap((date) => {
    const logs = new Map(read.logsOn(date).map((l) => [l.id, l]));
    return dosesForDate(date, medicines, slots, slotTimes).map((d) => ({
      ...d,
      state: doseState(d.at, logs.get(d.id), now, missedAfter),
    }));
  });

  const stored = db.select().from(appSettings).where(eq(appSettings.key, SENT_KEY)).get();
  const sent = pruneSent(parseSent(stored?.value), now, WINDOW_MS);
  const fresh = missedToAlert(doses, sent, now, WINDOW_MS);
  if (fresh.length === 0) return;

  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: strings.alerts.channel,
    importance: AndroidImportance.HIGH,
  });
  const h24 = phoneUses24h();
  for (const d of fresh.slice(-MAX_PER_CHECK)) {
    const med = medById.get(d.medicineId);
    const name = names.get(d.profileId) ?? '';
    if (!med) continue;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: strings.alerts.title(name),
        body: strings.alerts.body(name, medicineTitle(med), formatMinute(d.minuteOfDay, h24)),
        data: { profileId: d.profileId },
      },
      trigger: { channelId: CHANNEL_ID },
    });
  }

  const next = JSON.stringify([...sent, ...fresh.map((d) => ({ id: d.id, at: d.at }))]);
  db.insert(appSettings)
    .values({ key: SENT_KEY, value: next })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: next } })
    .run();
}

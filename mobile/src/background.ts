// Imported before expo-router/entry so the task exists when Android starts the
// app headless for a reminder button tap (app closed or in the background).
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';

import { db } from '@/db/client';
import migrations from '@/db/migrations/migrations';
import { ensureDeviceIdentity } from '@/db/device';
import { handleReminderAction } from '@/features/reminders';
import { refreshWidget } from '@/features/widget';

export const REMINDER_ACTION_TASK = 'medfolk-reminder-action';

TaskManager.defineTask<Notifications.NotificationTaskPayload>(
  REMINDER_ACTION_TASK,
  async ({ data, error }) => {
    if (error || !data || !('actionIdentifier' in data)) return;
    // A headless start skips the root layout, so make sure the schema is current.
    await migrate(db, migrations);
    await ensureDeviceIdentity();
    await handleReminderAction(data);
    await refreshWidget();
  },
);

void Notifications.registerTaskAsync(REMINDER_ACTION_TASK);

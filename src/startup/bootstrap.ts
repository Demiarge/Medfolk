import { ensureDeviceIdentity } from '@/db/device';
import { loadSettings } from '@/db/settings';
import { initWriter, onDataWritten } from '@/db/write';
import { refreshReminders, setupNotifications } from '@/features/reminders';
import { useSettingsStore } from '@/state/settings-store';

let unsubscribe: (() => void) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function scheduleRefresh() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void refreshReminders();
  }, 800);
}

// Runs after migrations, before the splash hides.
export async function bootstrap(): Promise<void> {
  const settings = await loadSettings();
  useSettingsStore.getState().hydrate(settings);
  await ensureDeviceIdentity();
  initWriter();

  await setupNotifications(settings.snoozeMinutes);
  unsubscribe?.();
  unsubscribe = onDataWritten(scheduleRefresh);
  void refreshReminders();
}

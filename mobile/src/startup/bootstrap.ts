import { ensureDeviceIdentity } from '@/db/device';
import { startHolderUpkeep } from '@/db/repos/holders';
import { loadSettings } from '@/db/settings';
import { initWriter, onDataWritten } from '@/db/write';
import { refreshCalendarExport } from '@/features/calendar-export';
import { refreshReminders, setupNotifications } from '@/features/reminders';
import { refreshWidget } from '@/features/widget';
import { useSettingsStore } from '@/state/settings-store';

let unsubscribe: (() => void) | null = null;
let stopHolders: (() => void) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let slowTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleRefresh() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void refreshReminders();
    void refreshWidget();
  }, 800);
  // Rebuilding the phone calendar is heavier; wait for edits to settle.
  if (slowTimer) clearTimeout(slowTimer);
  slowTimer = setTimeout(() => {
    slowTimer = null;
    void refreshCalendarExport();
  }, 5000);
}

/** Things derived from the data that live outside the app: reminders, widget, phone calendar. */
export function refreshOutside() {
  void refreshReminders();
  void refreshWidget();
  void refreshCalendarExport();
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
  refreshOutside();
  stopHolders?.();
  stopHolders = startHolderUpkeep();
}

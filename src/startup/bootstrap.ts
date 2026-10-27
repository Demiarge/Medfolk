import { ensureDeviceIdentity } from '@/db/device';
import { loadSettings } from '@/db/settings';
import { useSettingsStore } from '@/state/settings-store';

// Runs after migrations, before the splash hides.
export async function bootstrap(): Promise<void> {
  const settings = await loadSettings();
  useSettingsStore.getState().hydrate(settings);
  await ensureDeviceIdentity();
}

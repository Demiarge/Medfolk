import * as Device from 'expo-device';
import * as IntentLauncher from 'expo-intent-launcher';
import { Linking } from 'react-native';

// HyperOS/MIUI won't start a closed app for its alarms unless Autostart is on
// ("ProcessStarter: proc frequent died ... triggerType=alarm" in logcat), and
// it's off by default for apps not installed from Xiaomi's store.
const XIAOMI_FAMILY = ['xiaomi', 'redmi', 'poco'];

export function needsAutostart(): boolean {
  return [Device.manufacturer, Device.brand].some((name) =>
    XIAOMI_FAMILY.includes((name ?? '').toLowerCase()),
  );
}

export async function openAutostartSettings(): Promise<void> {
  try {
    await IntentLauncher.startActivityAsync('android.intent.action.MAIN', {
      packageName: 'com.miui.securitycenter',
      className: 'com.miui.permcenter.autostart.AutoStartManagementActivity',
    });
  } catch {
    await Linking.openSettings();
  }
}

export async function openBatterySettings(): Promise<void> {
  try {
    await IntentLauncher.startActivityAsync(
      IntentLauncher.ActivityAction.IGNORE_BATTERY_OPTIMIZATION_SETTINGS,
    );
  } catch {
    await Linking.openSettings();
  }
}

import { Screen } from '@/components/Screen';
import { AppLockSettings } from '@/features/AppLockUI';
import { strings } from '@/strings';

export default function LockSettingsScreen() {
  return (
    <Screen title={strings.lock.group} back padBottomInset>
      <AppLockSettings />
    </Screen>
  );
}

import { Screen } from '@/components/Screen';
import { SyncSettings } from '@/features/SyncSettings';
import { strings } from '@/strings';

export default function SyncSettingsScreen() {
  return (
    <Screen title={strings.sync.group} back padBottomInset>
      <SyncSettings />
    </Screen>
  );
}

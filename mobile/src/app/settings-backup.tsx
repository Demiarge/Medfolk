import { Screen } from '@/components/Screen';
import { BackupSettings } from '@/features/BackupSettings';
import { strings } from '@/strings';

export default function BackupSettingsScreen() {
  return (
    <Screen title={strings.backup.group} back padBottomInset>
      <BackupSettings />
    </Screen>
  );
}

import { Screen } from '@/components/Screen';
import { WidgetSettings } from '@/features/AppLockUI';
import { strings } from '@/strings';

export default function WidgetSettingsScreen() {
  return (
    <Screen title={strings.widget.group} back padBottomInset>
      <WidgetSettings />
    </Screen>
  );
}

import { Linking, View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppText } from '@/components/AppText';
import { Card } from '@/components/Card';
import { StatusChip } from '@/components/StatusChip';
import { Screen } from '@/components/Screen';
import {
  needsAutostart,
  openAutostartSettings,
  openBatterySettings,
} from '@/features/device-health';
import { requestExactAlarms, requestNotifications } from '@/features/reminders';
import { useReminderPermissions } from '@/hooks/use-reminder-permissions';
import { strings } from '@/strings';
import { useAppTheme } from '@/theme';

function Step({
  title,
  body,
  done,
  actionLabel,
  onAction,
}: {
  title: string;
  body: string;
  done?: boolean | null;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const theme = useAppTheme();
  return (
    <Card style={{ gap: theme.spacing.sm, marginTop: theme.spacing.md }}>
      <AppText variant="headline-md">{title}</AppText>
      <AppText variant="body-md" tone="variant">
        {body}
      </AppText>
      {done ? (
        <StatusChip kind="taken" label={strings.help.allowed} />
      ) : actionLabel && onAction ? (
        <AppButton variant="secondary" label={actionLabel} onPress={onAction} />
      ) : null}
    </Card>
  );
}

export default function RemindersHelpScreen() {
  const permissions = useReminderPermissions();
  return (
    <Screen title={strings.help.title} back padBottomInset>
      <View>
        <AppText variant="body-lg">{strings.help.intro}</AppText>
        <Step
          title={strings.help.notificationsTitle}
          body={strings.help.notificationsBody}
          done={permissions.notifications}
          actionLabel={strings.help.allowNotifications}
          onAction={() =>
            void requestNotifications().then((granted) => {
              if (!granted) void Linking.openSettings();
              permissions.refresh();
            })
          }
        />
        <Step
          title={strings.help.exactTitle}
          body={strings.help.exactBody}
          done={permissions.exact}
          actionLabel={strings.help.allowExact}
          onAction={() => void requestExactAlarms()}
        />
        <Step
          title={strings.help.batteryTitle}
          body={strings.help.batteryBody}
          actionLabel={strings.help.openBattery}
          onAction={() => void openBatterySettings()}
        />
        {needsAutostart() ? (
          <Step
            title={strings.help.xiaomiTitle}
            body={strings.help.xiaomiBody}
            actionLabel={strings.help.openAutostart}
            onAction={() => void openAutostartSettings()}
          />
        ) : null}
      </View>
    </Screen>
  );
}

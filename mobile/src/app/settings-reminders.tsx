import { useRouter } from 'expo-router';
import { Linking } from 'react-native';

import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { ChipRow, FilterChip } from '@/components/Chips';
import { FormSection, TimeField } from '@/components/Fields';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { DAY_SLOTS } from '@/domain/constants';
import {
  refreshReminders,
  requestExactAlarms,
  requestNotifications,
  setupNotifications,
} from '@/features/reminders';
import { useReminderPermissions } from '@/hooks/use-reminder-permissions';
import { useSettingsStore } from '@/state/settings-store';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

const MISSED_HOURS = [1, 2, 3, 4, 5, 6];
const SNOOZE_MINUTES = [5, 10, 15, 30];
const LOW_STOCK_DAYS = [3, 5, 7, 10, 14];

export default function ReminderSettingsScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  const permissions = useReminderPermissions();

  return (
    <Screen title={strings.settings.reminders} back padBottomInset>
      <ListRow
        icon={permissions.notifications ? icons.bell : icons.bellOff}
        title={strings.settings.notifications}
        subtitle={
          permissions.notifications
            ? strings.settings.notificationsOn
            : strings.settings.notificationsOff
        }
        divider
        onPress={() =>
          void requestNotifications().then((granted) => {
            if (!granted) void Linking.openSettings();
            permissions.refresh();
          })
        }
      />
      <ListRow
        icon={icons.time}
        title={strings.settings.exact}
        subtitle={permissions.exact ? strings.settings.exactOn : strings.settings.exactOff}
        divider
        onPress={() => void requestExactAlarms()}
      />
      <ListRow
        icon={icons.battery}
        title={strings.settings.help}
        trailing={<AppIcon name={icons.chevronRight} color={theme.colors.onSurfaceVariant} />}
        onPress={() => router.push('/reminders-help')}
      />
      <FormSection title={strings.settings.missedAfter}>
        <ChipRow>
          {MISSED_HOURS.map((h) => (
            <FilterChip
              key={h}
              label={strings.settings.hours(h)}
              selected={settings.missedThresholdHours === h}
              onPress={() => void update('missedThresholdHours', h)}
            />
          ))}
        </ChipRow>
      </FormSection>
      <FormSection title={strings.settings.snoozeLength}>
        <ChipRow>
          {SNOOZE_MINUTES.map((m) => (
            <FilterChip
              key={m}
              label={strings.settings.minutes(m)}
              selected={settings.snoozeMinutes === m}
              onPress={() =>
                void update('snoozeMinutes', m).then(async () => {
                  await setupNotifications(m);
                  await refreshReminders();
                })
              }
            />
          ))}
        </ChipRow>
      </FormSection>

      <FormSection title={strings.settings.defaultTimes}>
        {DAY_SLOTS.map((slot) => (
          <TimeField
            key={slot}
            label={strings.slots[slot]}
            minute={settings.defaultSlotMinutes[slot]}
            onChange={(minute) =>
              void update('defaultSlotMinutes', { ...settings.defaultSlotMinutes, [slot]: minute })
            }
          />
        ))}
        <AppText variant="body-sm" tone="variant">
          {strings.settings.defaultTimesHint}
        </AppText>
      </FormSection>

      <FormSection title={strings.settings.lowStock}>
        <ChipRow>
          {LOW_STOCK_DAYS.map((d) => (
            <FilterChip
              key={d}
              label={strings.settings.days(d)}
              selected={settings.lowStockDays === d}
              onPress={() => void update('lowStockDays', d)}
            />
          ))}
        </ChipRow>
      </FormSection>
    </Screen>
  );
}

import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Linking } from 'react-native';

import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { ChipRow, FilterChip } from '@/components/Chips';
import { FormSection, TimeField } from '@/components/Fields';
import { GroupTitle, ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { DAY_SLOTS, type Appearance } from '@/domain/constants';
import { CURRENCIES, currencyInfo } from '@/domain/money';
import { useProfiles } from '@/db/queries';
import {
  refreshReminders,
  requestExactAlarms,
  requestNotifications,
  setupNotifications,
} from '@/features/reminders';
import { AppLockSettings, WidgetSettings } from '@/features/AppLockUI';
import { BackupSettings } from '@/features/BackupSettings';
import { SyncSettings } from '@/features/SyncSettings';
import { useReminderPermissions } from '@/hooks/use-reminder-permissions';
import { useSettingsStore } from '@/state/settings-store';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

const APPEARANCE_ROWS: { value: Appearance; title: string; subtitle?: string }[] = [
  {
    value: 'system',
    title: strings.settings.appearanceSystem,
    subtitle: strings.settings.appearanceSystemHint,
  },
  { value: 'light', title: strings.settings.appearanceLight },
  { value: 'dark', title: strings.settings.appearanceDark },
];

const MISSED_HOURS = [1, 2, 3, 4, 5, 6];
const SNOOZE_MINUTES = [5, 10, 15, 30];
const LOW_STOCK_DAYS = [3, 5, 7, 10, 14];

export default function SettingsScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  const profiles = useProfiles();
  const permissions = useReminderPermissions();
  const info = currencyInfo(settings.currency);

  return (
    <Screen title={strings.settings.title} back padBottomInset>
      <GroupTitle>{strings.settings.profiles}</GroupTitle>
      {profiles.map((p) => (
        <ListRow
          key={p.id}
          title={p.name}
          trailing={<AppIcon name={icons.chevronRight} color={theme.colors.onSurfaceVariant} />}
          onPress={() => router.push({ pathname: '/profile/[id]', params: { id: p.id } })}
          divider
          leading={<Avatar name={p.name} color={p.color} size="list" />}
        />
      ))}
      <ListRow
        icon={icons.add}
        title={strings.profiles.add}
        onPress={() => router.push('/profile/new')}
      />

      <SyncSettings />

      <GroupTitle>{strings.settings.appearance}</GroupTitle>
      {APPEARANCE_ROWS.map((row, index) => {
        const selected = row.value === settings.appearance;
        return (
          <ListRow
            key={row.value}
            title={row.title}
            subtitle={row.subtitle}
            role="radio"
            checked={selected}
            divider={index < APPEARANCE_ROWS.length - 1}
            onPress={() => void update('appearance', row.value)}
            trailing={
              <AppIcon
                name={selected ? icons.radioOn : icons.radioOff}
                color={selected ? theme.colors.primary : theme.colors.onSurfaceVariant}
              />
            }
          />
        );
      })}

      <GroupTitle>{strings.settings.reminders}</GroupTitle>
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

      <FormSection title={strings.settings.currency}>
        <ChipRow>
          {CURRENCIES.map((c) => (
            <FilterChip
              key={c.code}
              label={`${c.symbol} ${c.code}`}
              selected={settings.currency === c.code}
              onPress={() => void update('currency', c.code)}
            />
          ))}
        </ChipRow>
      </FormSection>
      <FormSection title={strings.settings.currencyStyle}>
        <ChipRow>
          <FilterChip
            label={`${info.symbol}65`}
            selected={settings.currencyStyle === 'symbol'}
            onPress={() => void update('currencyStyle', 'symbol')}
          />
          <FilterChip
            label={`${info.text} 65`}
            selected={settings.currencyStyle === 'text'}
            onPress={() => void update('currencyStyle', 'text')}
          />
        </ChipRow>
      </FormSection>

      <BackupSettings />

      <AppLockSettings />

      <WidgetSettings />

      <GroupTitle>{strings.settings.about}</GroupTitle>
      <ListRow
        icon={icons.about}
        title={strings.settings.version(Constants.expoConfig?.version ?? '?')}
        subtitle={strings.settings.aboutHint}
      />
    </Screen>
  );
}

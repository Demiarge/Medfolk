import Constants from 'expo-constants';
import { useRouter, type Href } from 'expo-router';

import { AppIcon } from '@/components/AppIcon';
import { Avatar } from '@/components/Avatar';
import { GroupTitle, ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import type { Appearance } from '@/domain/constants';
import { currencyInfo } from '@/domain/money';
import { useProfiles } from '@/db/queries';
import { usePeers } from '@/db/repos/peers';
import { useReceivedFrom } from '@/features/Sharing';
import { useSettingsStore } from '@/state/settings-store';
import { strings } from '@/strings';
import { icons, useAppTheme, type IconName } from '@/theme';

const APPEARANCE_ROWS: { value: Appearance; title: string; subtitle?: string }[] = [
  {
    value: 'system',
    title: strings.settings.appearanceSystem,
    subtitle: strings.settings.appearanceSystemHint,
  },
  { value: 'light', title: strings.settings.appearanceLight },
  { value: 'dark', title: strings.settings.appearanceDark },
];

export default function SettingsScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  const profiles = useProfiles();
  const peers = usePeers();
  const from = useReceivedFrom();
  const info = currencyInfo(settings.currency);
  const widgetProfile = profiles.find((p) => p.id === settings.widgetProfile)?.name;

  const pages: { icon: IconName; title: string; subtitle: string; href: Href }[] = [
    {
      icon: icons.bell,
      title: strings.settings.reminders,
      subtitle: strings.settings.remindersSummary(
        settings.missedThresholdHours,
        settings.snoozeMinutes,
      ),
      href: '/settings-reminders',
    },
    {
      icon: icons.taka,
      title: strings.settings.currency,
      subtitle: `${info.symbol} ${info.code}`,
      href: '/settings-currency',
    },
    {
      icon: icons.sync,
      title: strings.sync.group,
      subtitle: strings.settings.syncSummary(peers.length),
      href: '/settings-sync',
    },
    {
      icon: icons.backup,
      title: strings.backup.group,
      subtitle: strings.settings.backupSummary,
      href: '/settings-backup',
    },
    {
      icon: icons.lock,
      title: strings.lock.group,
      subtitle: settings.appLock ? strings.lock.on : strings.lock.off,
      href: '/settings-lock',
    },
    {
      icon: icons.tabTodayInactive,
      title: strings.widget.group,
      subtitle: strings.settings.widgetSummary(widgetProfile ?? strings.profiles.all),
      href: '/settings-widget',
    },
    {
      icon: icons.about,
      title: strings.settings.about,
      subtitle: strings.settings.version(Constants.expoConfig?.version ?? '?'),
      href: '/about',
    },
  ];

  return (
    <Screen title={strings.settings.title} back padBottomInset>
      <GroupTitle>{strings.settings.profiles}</GroupTitle>
      {profiles.map((p) => (
        <ListRow
          key={p.id}
          title={p.name}
          subtitle={from.has(p.id) ? strings.share.fromPhone(from.get(p.id)!) : undefined}
          trailing={<AppIcon name={icons.chevronRight} color={theme.colors.onSurfaceVariant} />}
          onPress={() => router.push({ pathname: '/profile/[id]', params: { id: p.id } })}
          divider
          leading={<Avatar name={p.name} avatar={p.avatar} size="list" />}
        />
      ))}
      <ListRow
        icon={icons.add}
        title={strings.profiles.add}
        onPress={() => router.push('/profile/new')}
      />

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

      <GroupTitle>{strings.settings.more}</GroupTitle>
      {pages.map((page, i) => (
        <ListRow
          key={page.title}
          icon={page.icon}
          title={page.title}
          subtitle={page.subtitle}
          trailing={<AppIcon name={icons.chevronRight} color={theme.colors.onSurfaceVariant} />}
          onPress={() => router.push(page.href)}
          divider={i < pages.length - 1}
        />
      ))}
    </Screen>
  );
}

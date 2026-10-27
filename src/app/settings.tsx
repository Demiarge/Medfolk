import Constants from 'expo-constants';

import { AppIcon } from '@/components/AppIcon';
import { GroupTitle, ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import type { Appearance } from '@/domain/constants';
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

export default function SettingsScreen() {
  const theme = useAppTheme();
  const appearance = useSettingsStore((s) => s.settings.appearance);
  const update = useSettingsStore((s) => s.update);

  return (
    <Screen title={strings.settings.title} back padBottomInset>
      <GroupTitle>{strings.settings.appearance}</GroupTitle>
      {APPEARANCE_ROWS.map((row, index) => {
        const selected = row.value === appearance;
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

      <GroupTitle>{strings.settings.about}</GroupTitle>
      <ListRow
        icon={icons.about}
        title={strings.settings.version(Constants.expoConfig?.version ?? '?')}
        subtitle={strings.settings.aboutHint}
      />
    </Screen>
  );
}

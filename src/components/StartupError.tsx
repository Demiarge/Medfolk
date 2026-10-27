import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

import { AppIcon } from './AppIcon';
import { AppText } from './AppText';

// Shown when migrations or bootstrap fail.
export function StartupError({ error }: { error: Error }) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.page,
        {
          backgroundColor: theme.colors.background,
          paddingTop: insets.top + theme.spacing.xl,
          paddingHorizontal: theme.spacing.base,
          gap: theme.spacing.sm,
        },
      ]}>
      <AppIcon name={icons.missed} size={theme.sizes.iconEmptyState} color={theme.colors.error} />
      <AppText variant="headline-md" accessibilityRole="header">
        {strings.startup.dbErrorTitle}
      </AppText>
      <AppText variant="body-lg">{strings.startup.dbErrorHint}</AppText>
      <AppText variant="body-sm" tone="variant" selectable>
        {error.message}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
});

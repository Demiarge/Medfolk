import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

import { AppText } from './AppText';
import { IconButton } from './IconButton';

type AppBarProps = {
  back?: boolean;
  leading?: ReactNode;
  showSettings?: boolean;
  divider?: boolean;
};

export function AppBar({ back, leading, showSettings, divider }: AppBarProps) {
  const theme = useAppTheme();
  return (
    <View
      style={[
        styles.bar,
        {
          minHeight: theme.sizes.topAppBar,
          paddingHorizontal: theme.spacing.sm,
          backgroundColor: theme.colors.background,
          borderBottomWidth: theme.sizes.stroke,
          borderBottomColor: divider ? theme.colors.outlineVariant : theme.colors.background,
        },
      ]}>
      <View style={styles.leading}>
        {back ? (
          <IconButton
            icon={icons.back}
            accessibilityLabel={strings.common.back}
            onPress={() => router.back()}
          />
        ) : (
          (leading ?? (
            <AppText
              variant="label-md"
              style={{ paddingHorizontal: theme.spacing.sm }}
              accessibilityRole="header">
              {strings.appName}
            </AppText>
          ))
        )}
      </View>
      {showSettings ? (
        <IconButton
          icon={icons.settings}
          accessibilityLabel={strings.common.settings}
          onPress={() => router.push('/settings')}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  leading: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
});

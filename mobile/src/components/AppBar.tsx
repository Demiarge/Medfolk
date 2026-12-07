import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

import { AppText } from './AppText';
import { IconButton } from './IconButton';
import { ProfileSwitcher } from './ProfileSwitcher';

type AppBarProps = {
  back?: boolean;
  showProfile?: boolean;
  showSettings?: boolean;
  divider?: boolean;
  /** Extra icon buttons on the right, e.g. an overflow menu. */
  actions?: ReactNode;
};

export function AppBar({ back, showProfile, showSettings, divider, actions }: AppBarProps) {
  const router = useRouter();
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
        ) : showProfile ? (
          <ProfileSwitcher />
        ) : (
          <AppText
            variant="label-md"
            style={{ paddingHorizontal: theme.spacing.sm }}
            accessibilityRole="header">
            {strings.appName}
          </AppText>
        )}
      </View>
      <View style={styles.actions}>
        {actions}
        {showSettings ? (
          <IconButton
            icon={icons.settings}
            accessibilityLabel={strings.common.settings}
            onPress={() => router.push('/settings')}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  leading: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
  actions: { flexDirection: 'row', alignItems: 'center' },
});

import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type AccessibilityRole } from 'react-native';

import { useAppTheme, type IconName } from '@/theme';

import { AppIcon } from './AppIcon';
import { AppText } from './AppText';

type ListRowProps = {
  title: string;
  subtitle?: string;
  icon?: IconName;
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  role?: AccessibilityRole;
  checked?: boolean;
  selected?: boolean;
  divider?: boolean;
};

export function ListRow({
  title,
  subtitle,
  icon,
  leading,
  trailing,
  onPress,
  role,
  checked,
  selected,
  divider,
}: ListRowProps) {
  const theme = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={role ?? (onPress ? 'button' : undefined)}
      accessibilityState={{ checked, selected }}
      android_ripple={{ color: theme.colors.ripple }}
      style={[
        styles.row,
        {
          minHeight: subtitle ? theme.sizes.listRowWithSubtitle : theme.sizes.listRow,
          paddingHorizontal: theme.spacing.base,
          paddingVertical: theme.spacing.sm,
          gap: theme.spacing.base,
          backgroundColor: theme.colors.background,
          borderBottomWidth: divider ? theme.sizes.stroke : 0,
          borderBottomColor: theme.colors.outlineVariant,
        },
      ]}>
      {leading}
      {icon ? <AppIcon name={icon} color={theme.colors.onSurfaceVariant} /> : null}
      <View style={styles.text}>
        <AppText variant="body-lg">{title}</AppText>
        {subtitle ? (
          <AppText variant="body-sm" tone="variant">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {trailing}
    </Pressable>
  );
}

export function GroupTitle({ children }: { children: string }) {
  const theme = useAppTheme();
  return (
    <AppText
      variant="label-md"
      tone="variant"
      accessibilityRole="header"
      style={{ marginTop: theme.spacing.lg, paddingBottom: theme.spacing.xs }}>
      {children}
    </AppText>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  text: { flex: 1 },
});

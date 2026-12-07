import { StyleSheet, View } from 'react-native';

import { useAppTheme, type IconName } from '@/theme';

import { AppButton } from './AppButton';
import { AppIcon } from './AppIcon';
import { AppText } from './AppText';

type EmptyStateProps = {
  icon: IconName;
  title: string;
  hint: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function EmptyState({ icon, title, hint, actionLabel, onAction }: EmptyStateProps) {
  const theme = useAppTheme();
  return (
    <View
      style={[
        styles.container,
        {
          marginTop: theme.spacing.xl,
          gap: theme.spacing.sm,
          paddingHorizontal: theme.spacing.base,
        },
      ]}>
      <AppIcon
        name={icon}
        size={theme.sizes.iconEmptyState}
        color={theme.colors.onSurfaceVariant}
      />
      <AppText variant="headline-md" style={styles.center} accessibilityRole="header">
        {title}
      </AppText>
      <AppText variant="body-md" tone="variant" style={styles.center}>
        {hint}
      </AppText>
      {actionLabel && onAction ? (
        <View style={{ marginTop: theme.spacing.base }}>
          <AppButton label={actionLabel} onPress={onAction} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center' },
  center: { textAlign: 'center' },
});

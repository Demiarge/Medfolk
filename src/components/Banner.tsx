import { StyleSheet, View } from 'react-native';

import { useAppTheme, type IconName } from '@/theme';

import { AppButton } from './AppButton';
import { AppIcon } from './AppIcon';
import { AppText } from './AppText';
import { Card } from './Card';

type BannerProps = {
  icon: IconName;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
};

export function Banner({
  icon,
  title,
  body,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
}: BannerProps) {
  const theme = useAppTheme();
  return (
    <Card style={{ gap: theme.spacing.sm, marginTop: theme.spacing.md }}>
      <View style={[styles.row, { gap: theme.spacing.md }]}>
        <AppIcon name={icon} color={theme.colors.info} />
        <AppText variant="headline-md" style={styles.flex}>
          {title}
        </AppText>
      </View>
      <AppText variant="body-md" tone="variant">
        {body}
      </AppText>
      {actionLabel && onAction ? (
        <AppButton variant="secondary" label={actionLabel} onPress={onAction} />
      ) : null}
      {secondaryLabel && onSecondary ? (
        <AppButton variant="text" label={secondaryLabel} onPress={onSecondary} />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
});

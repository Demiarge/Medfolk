import { StyleSheet } from 'react-native';
import { Button } from 'react-native-paper';

import { useAppTheme, type IconName } from '@/theme';

export type AppButtonVariant = 'primary' | 'secondary' | 'text' | 'destructive';

type AppButtonProps = {
  label: string;
  onPress: () => void;
  variant?: AppButtonVariant;
  icon?: IconName;
  disabled?: boolean;
  fullWidth?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
};

export function AppButton({
  label,
  onPress,
  variant = 'primary',
  icon,
  disabled,
  fullWidth,
  accessibilityLabel,
  accessibilityHint,
}: AppButtonProps) {
  const theme = useAppTheme();
  const isMain = variant === 'primary' || variant === 'secondary';

  const textColor =
    variant === 'primary'
      ? theme.colors.onPrimary
      : variant === 'destructive'
        ? theme.colors.error
        : theme.colors.onSurface;

  return (
    <Button
      mode={variant === 'primary' ? 'contained' : variant === 'secondary' ? 'outlined' : 'text'}
      onPress={onPress}
      icon={icon}
      disabled={disabled}
      buttonColor={variant === 'primary' ? theme.colors.primary : undefined}
      textColor={disabled ? undefined : textColor}
      rippleColor={theme.colors.ripple}
      // 0 = no cap; Paper caps label scaling at 1.5 by default
      maxFontSizeMultiplier={0}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      style={[
        { borderRadius: theme.radius.sm },
        variant === 'secondary' && {
          borderColor: theme.colors.outline,
          borderWidth: theme.sizes.stroke,
          backgroundColor: theme.colors.background,
        },
        fullWidth && styles.fullWidth,
      ]}
      contentStyle={{
        minHeight: isMain ? theme.sizes.mainAction : theme.sizes.touchTarget,
        paddingHorizontal: isMain ? theme.spacing.sm : 0,
      }}
      labelStyle={theme.typography[isMain ? 'label-lg' : 'label-md']}>
      {label}
    </Button>
  );
}

const styles = StyleSheet.create({
  fullWidth: { alignSelf: 'stretch' },
});

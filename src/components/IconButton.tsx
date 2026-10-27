import { IconButton as PaperIconButton } from 'react-native-paper';

import { useAppTheme, type IconName } from '@/theme';

type IconButtonProps = {
  icon: IconName;
  accessibilityLabel: string;
  onPress: () => void;
  color?: string;
  disabled?: boolean;
};

export function IconButton({
  icon,
  accessibilityLabel,
  onPress,
  color,
  disabled,
}: IconButtonProps) {
  const theme = useAppTheme();
  const padding = (theme.sizes.touchTarget - theme.sizes.icon) / 2;
  return (
    <PaperIconButton
      icon={icon}
      size={theme.sizes.icon}
      iconColor={color ?? theme.colors.onSurface}
      rippleColor={theme.colors.ripple}
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      style={{
        margin: 0,
        width: theme.sizes.touchTarget,
        height: theme.sizes.touchTarget,
        padding,
      }}
    />
  );
}

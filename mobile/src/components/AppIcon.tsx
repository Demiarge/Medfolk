import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';

import { useAppTheme, type IconName } from '@/theme';

type AppIconProps = {
  name: IconName;
  size?: number;
  color?: string;
};

export function AppIcon({ name, size, color }: AppIconProps) {
  const theme = useAppTheme();
  return (
    <MaterialCommunityIcons
      name={name}
      size={size ?? theme.sizes.icon}
      color={color ?? theme.colors.onSurface}
      accessibilityElementsHidden
      importantForAccessibility="no"
    />
  );
}

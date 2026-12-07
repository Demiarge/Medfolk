import type { ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { useAppTheme } from '@/theme';

type CardProps = {
  children: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
};

export function Card({
  children,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  style,
}: CardProps) {
  const theme = useAppTheme();
  const base: ViewStyle = {
    backgroundColor: theme.colors.surfaceVariant,
    borderColor: theme.colors.outlineVariant,
    borderWidth: theme.sizes.stroke,
    borderRadius: theme.radius.md,
    padding: theme.spacing.base,
    overflow: 'hidden',
  };
  if (!onPress) {
    return (
      <View style={[base, style]} accessibilityLabel={accessibilityLabel}>
        {children}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      android_ripple={{ color: theme.colors.ripple }}
      style={({ pressed }) => [
        base,
        pressed && { backgroundColor: theme.colors.surfacePressed },
        style,
      ]}>
      {children}
    </Pressable>
  );
}

import { View } from 'react-native';

import type { StockLevel } from '@/domain/stock';
import { useAppTheme } from '@/theme';

type MeterProps = {
  /** 0..1 */
  fraction: number;
  level?: StockLevel | null;
};

// Plain Views: Paper's ProgressBar track is surfaceVariant, which is the card color.
export function Meter({ fraction, level }: MeterProps) {
  const theme = useAppTheme();
  const fill =
    level === 'empty'
      ? theme.colors.error
      : level === 'low'
        ? theme.colors.warning
        : theme.colors.onSurface;
  const pct = `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%` as const;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        height: theme.sizes.meter,
        borderRadius: theme.radius.full,
        backgroundColor: theme.colors.surfacePressed,
        overflow: 'hidden',
      }}>
      <View
        style={{
          width: pct,
          height: '100%',
          borderRadius: theme.radius.full,
          backgroundColor: fill,
        }}
      />
    </View>
  );
}

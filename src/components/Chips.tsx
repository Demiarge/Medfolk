import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { icons, useAppTheme, type IconName } from '@/theme';

import { AppIcon } from './AppIcon';
import { AppText } from './AppText';

type FilterChipProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: IconName;
  /** Leading dot, e.g. a profile color. */
  dotColor?: string;
};

export function FilterChip({ label, selected, onPress, icon, dotColor }: FilterChipProps) {
  const theme = useAppTheme();
  const fg = selected ? theme.colors.onPrimary : theme.colors.onSurface;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      android_ripple={{ color: theme.colors.ripple }}
      style={[
        styles.row,
        {
          minHeight: theme.sizes.filterChip,
          paddingHorizontal: theme.spacing.md,
          gap: theme.spacing.xs,
          borderRadius: theme.radius.sm,
          borderWidth: theme.sizes.stroke,
          borderColor: selected ? theme.colors.primary : theme.colors.outline,
          backgroundColor: selected ? theme.colors.primary : theme.colors.background,
        },
      ]}>
      {selected ? <AppIcon name={icons.check} size={theme.sizes.iconInChip} color={fg} /> : null}
      {dotColor ? (
        <View
          style={{
            width: theme.sizes.filterChipDot,
            height: theme.sizes.filterChipDot,
            borderRadius: theme.radius.full,
            backgroundColor: dotColor,
          }}
        />
      ) : null}
      {icon && !selected ? <AppIcon name={icon} size={theme.sizes.iconInChip} color={fg} /> : null}
      <AppText variant="label-md" style={{ color: fg }}>
        {label}
      </AppText>
    </Pressable>
  );
}

type ChoiceTileProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: IconName;
};

export function ChoiceTile({ label, selected, onPress, icon }: ChoiceTileProps) {
  const theme = useAppTheme();
  const fg = selected ? theme.colors.onPrimary : theme.colors.onSurface;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      android_ripple={{ color: theme.colors.ripple }}
      style={[
        styles.tile,
        {
          minHeight: theme.sizes.choiceTile,
          padding: theme.spacing.md,
          gap: theme.spacing.sm,
          borderRadius: theme.radius.md,
          borderWidth: theme.sizes.stroke,
          borderColor: selected ? theme.colors.primary : theme.colors.outline,
          backgroundColor: selected ? theme.colors.primary : theme.colors.background,
        },
      ]}>
      {icon ? <AppIcon name={icon} color={fg} /> : null}
      <AppText variant="label-md" style={[styles.tileText, { color: fg }]}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** Two columns of choice tiles (2 x 2 for meal timing). */
export function TileGrid({ children }: { children: ReactNode }) {
  const theme = useAppTheme();
  return <View style={[styles.grid, { gap: theme.spacing.sm }]}>{children}</View>;
}

export function ChipRow({ children }: { children: ReactNode }) {
  const theme = useAppTheme();
  return <View style={[styles.wrap, { gap: theme.spacing.sm }]}>{children}</View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  tile: { flexDirection: 'row', alignItems: 'center', flexBasis: '47%', flexGrow: 1 },
  tileText: { flexShrink: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
});

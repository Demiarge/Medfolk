import { Pressable, StyleSheet, View } from 'react-native';

import { PROFILE_COLORS, type ProfileColor } from '@/domain/constants';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

import { AppIcon } from './AppIcon';

type ColorSwatchesProps = { value: ProfileColor; onChange: (color: ProfileColor) => void };

export function ColorSwatches({ value, onChange }: ColorSwatchesProps) {
  const theme = useAppTheme();
  return (
    <View style={[styles.row, { gap: theme.spacing.sm }]}>
      {PROFILE_COLORS.map((color) => {
        const selected = color === value;
        return (
          <Pressable
            key={color}
            onPress={() => onChange(color)}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={strings.a11y.profileColor(strings.profiles.colors[color])}
            style={[
              styles.center,
              {
                width: theme.sizes.touchTarget,
                height: theme.sizes.touchTarget,
                borderRadius: theme.radius.full,
                backgroundColor: theme.colors.profile[color],
                borderWidth: selected ? theme.sizes.todayRing : 0,
                borderColor: theme.colors.onSurface,
              },
            ]}>
            {selected ? <AppIcon name={icons.check} color={theme.colors.onProfile} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap' },
  center: { alignItems: 'center', justifyContent: 'center' },
});

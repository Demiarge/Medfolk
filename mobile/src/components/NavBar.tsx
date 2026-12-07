import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, View } from 'react-native';

import { useAppTheme } from '@/theme';

import { AppText } from './AppText';

// Custom instead of Paper's bar so sizes come from the theme and labels scale with font size.
export function NavBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const theme = useAppTheme();

  return (
    <View
      role="tablist"
      style={[
        styles.bar,
        {
          backgroundColor: theme.colors.background,
          borderTopWidth: theme.sizes.stroke,
          borderTopColor: theme.colors.outlineVariant,
          paddingBottom: insets.bottom,
        },
      ]}>
      {state.routes.map((route, index) => {
        const descriptor = descriptors[route.key];
        if (!descriptor) return null;
        const { options } = descriptor;
        const focused = index === state.index;
        const label = typeof options.title === 'string' ? options.title : route.name;
        const color = focused ? theme.colors.onSurface : theme.colors.onSurfaceVariant;

        const onPress = () => {
          const event = emitter.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        };
        const onLongPress = () => emitter.emit({ type: 'tabLongPress', target: route.key });

        return (
          <Pressable
            key={route.key}
            role="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
            onPress={onPress}
            onLongPress={onLongPress}
            android_ripple={{ color: theme.colors.ripple, borderless: true }}
            style={[
              styles.item,
              {
                minHeight: theme.sizes.navBar,
                paddingTop: theme.spacing.md,
                paddingBottom: theme.spacing.base,
                paddingHorizontal: theme.spacing.xs,
                gap: theme.spacing.xs,
              },
            ]}>
            <View
              style={[
                styles.indicator,
                {
                  width: theme.sizes.navIndicatorWidth,
                  height: theme.sizes.navIndicatorHeight,
                  borderRadius: theme.radius.full,
                  backgroundColor: focused ? theme.colors.surfacePressed : theme.colors.background,
                },
              ]}>
              {options.tabBarIcon?.({ focused, color, size: theme.sizes.icon })}
            </View>
            {/* Four fixed columns: at 2x system text the words wrapped mid-word and fell
                off-screen, so cap the growth and shrink to fit one line. */}
            <AppText
              variant="label-sm"
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.5}
              style={[styles.label, { color }]}>
              {label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row' },
  item: { flex: 1, alignItems: 'center', justifyContent: 'flex-start' },
  indicator: { alignItems: 'center', justifyContent: 'center' },
  label: { textAlign: 'center' },
});

import { useState, type ReactNode } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme } from '@/theme';

import { AppBar } from './AppBar';
import { AppText } from './AppText';

type ScreenProps = {
  title: string;
  subtitle?: string;
  back?: boolean;
  showSettings?: boolean;
  // stack screens only; on tabs the nav bar already pads for the system bar
  padBottomInset?: boolean;
  overlay?: ReactNode;
  children?: ReactNode;
};

export function Screen({
  title,
  subtitle,
  back,
  showSettings,
  padBottomInset,
  overlay,
  children,
}: ScreenProps) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const [scrolled, setScrolled] = useState(false);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = event.nativeEvent.contentOffset.y > 0;
    if (next !== scrolled) setScrolled(next);
  };

  return (
    <View
      style={[styles.page, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
      <AppBar back={back} showSettings={showSettings} divider={scrolled} />
      <ScrollView
        onScroll={onScroll}
        scrollEventThrottle={32}
        contentContainerStyle={{
          paddingHorizontal: theme.spacing.base,
          paddingBottom: theme.spacing.xxl + (padBottomInset ? insets.bottom : 0),
        }}>
        <View style={{ marginBottom: theme.spacing.sm }}>
          <AppText variant="headline-display" accessibilityRole="header">
            {title}
          </AppText>
          {subtitle ? (
            <AppText variant="body-md" tone="variant">
              {subtitle}
            </AppText>
          ) : null}
        </View>
        {children}
      </ScrollView>
      {overlay}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
});

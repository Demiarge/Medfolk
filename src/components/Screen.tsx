import { useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import {
  KeyboardAvoidingView,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { ProgressBar } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useIsSyncing } from '@/state/sync-store';
import { strings } from '@/strings';
import { useAppTheme } from '@/theme';

import { AppBar } from './AppBar';
import { AppText } from './AppText';
import { SnackbarHost } from './SnackbarHost';

type ScreenProps = {
  title?: string;
  subtitle?: string;
  back?: boolean;
  showProfile?: boolean;
  showSettings?: boolean;
  actions?: ReactNode;
  // stack screens only; on tabs the nav bar already pads for the system bar
  padBottomInset?: boolean;
  /** Pinned below the scroll view, above the keyboard (e.g. Save). */
  footer?: ReactNode;
  /** Drawn over the scroll view, e.g. a FAB. */
  overlay?: ReactNode;
  scrollRef?: RefObject<ComponentRef<typeof ScrollView> | null>;
  refreshing?: boolean;
  onRefresh?: () => void;
  children?: ReactNode;
};

export function Screen({
  title,
  subtitle,
  back,
  showProfile,
  showSettings,
  actions,
  padBottomInset,
  footer,
  overlay,
  scrollRef,
  refreshing,
  onRefresh,
  children,
}: ScreenProps) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const [scrolled, setScrolled] = useState(false);
  const syncing = useIsSyncing();
  const bottomInset = padBottomInset ? insets.bottom : 0;

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = event.nativeEvent.contentOffset.y > 0;
    if (next !== scrolled) setScrolled(next);
  };

  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={[styles.page, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
      <AppBar
        back={back}
        showProfile={showProfile}
        showSettings={showSettings}
        actions={actions}
        divider={scrolled}
      />
      {syncing ? (
        <ProgressBar
          indeterminate
          color={theme.colors.primary}
          style={{ height: theme.sizes.doseBar, backgroundColor: theme.colors.surfaceVariant }}
          accessibilityLabel={strings.sync.syncing}
        />
      ) : null}
      <ScrollView
        ref={scrollRef}
        onScroll={onScroll}
        scrollEventThrottle={32}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined
        }
        contentContainerStyle={{
          paddingHorizontal: theme.spacing.base,
          paddingBottom: theme.spacing.xxl + (footer ? 0 : bottomInset),
        }}>
        {title ? (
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
        ) : null}
        {children}
      </ScrollView>
      {footer ? (
        <View
          style={{
            paddingHorizontal: theme.spacing.base,
            paddingTop: theme.spacing.md,
            paddingBottom: theme.spacing.md + bottomInset,
            borderTopWidth: theme.sizes.stroke,
            borderTopColor: theme.colors.outlineVariant,
            backgroundColor: theme.colors.background,
          }}>
          {footer}
        </View>
      ) : null}
      {overlay}
      <SnackbarHost />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
});

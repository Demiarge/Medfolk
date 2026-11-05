import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme } from '@/theme';

import { AppText } from './AppText';

type SheetProps = {
  visible: boolean;
  onDismiss: () => void;
  title?: string;
  children: ReactNode;
  /** Pinned under the scrolling content, e.g. a Save button. */
  footer?: ReactNode;
};

export function Sheet({ visible, onDismiss, title, children, footer }: SheetProps) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={visible}
      onRequestClose={onDismiss}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <Pressable
          style={[styles.fill, { backgroundColor: theme.colors.scrim }]}
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel={title}
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderTopLeftRadius: theme.radius.lg,
              borderTopRightRadius: theme.radius.lg,
              borderTopWidth: theme.dark ? theme.sizes.stroke : 0,
              borderColor: theme.colors.outlineVariant,
              paddingBottom: insets.bottom + theme.spacing.base,
              paddingTop: theme.spacing.sm,
            },
          ]}>
          <View
            style={[
              styles.handle,
              {
                width: theme.sizes.sheetHandleWidth,
                height: theme.sizes.sheetHandleHeight,
                borderRadius: theme.radius.full,
                backgroundColor: theme.colors.outline,
                marginBottom: theme.spacing.md,
              },
            ]}
          />
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: theme.spacing.lg,
              gap: theme.spacing.base,
            }}>
            {title ? (
              <AppText variant="headline-md" accessibilityRole="header">
                {title}
              </AppText>
            ) : null}
            {children}
          </ScrollView>
          {footer ? (
            <View style={{ paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.base }}>
              {footer}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheet: { maxHeight: '90%' },
  handle: { alignSelf: 'center' },
});

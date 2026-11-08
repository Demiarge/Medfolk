import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { strings } from '@/strings';
import { useAppTheme } from '@/theme';

import { AppButton } from './AppButton';
import { AppText } from './AppText';

type ConfirmDialogProps = {
  visible: boolean;
  title: string;
  body?: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
};

// A native Modal rather than Paper's Portal dialog: Portal content renders
// under other Modals, so a confirm opened from a bottom sheet would be hidden.
export function ConfirmDialog({
  visible,
  title,
  body,
  confirmLabel,
  cancelLabel,
  destructive,
  onConfirm,
  onDismiss,
}: ConfirmDialogProps) {
  const theme = useAppTheme();
  return (
    <Modal
      visible={visible}
      onRequestClose={onDismiss}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent>
      <View
        style={[styles.center, { backgroundColor: theme.colors.scrim, padding: theme.spacing.lg }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onDismiss} accessible={false} />
        <View
          accessibilityViewIsModal
          style={[
            styles.dialog,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderRadius: theme.radius.lg,
              padding: theme.spacing.lg,
              gap: theme.spacing.base,
              borderWidth: theme.dark ? theme.sizes.stroke : 0,
              borderColor: theme.colors.outlineVariant,
            },
          ]}>
          <AppText variant="headline-md" accessibilityRole="header">
            {title}
          </AppText>
          {body ? <AppText variant="body-lg">{body}</AppText> : null}
          <View style={[styles.actions, { gap: theme.spacing.sm }]}>
            <AppButton
              variant="text"
              label={cancelLabel ?? strings.common.cancel}
              onPress={onDismiss}
            />
            <AppButton
              variant={destructive ? 'destructive' : 'text'}
              label={confirmLabel}
              onPress={onConfirm}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  dialog: { width: '100%' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap' },
});

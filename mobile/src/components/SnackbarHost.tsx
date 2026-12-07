import { useIsFocused } from 'expo-router';
import { Snackbar } from 'react-native-paper';

import { useUiStore } from '@/state/ui-store';
import { useAppTheme } from '@/theme';

// Short confirmations ("Saved") flash for about a second. Longer messages need time to be
// read, and an Undo needs time to be tapped.
const QUICK_MS = 1000;
const READ_MS = 2500;
const ACTION_MS = 3000;
const SHORT_TEXT = 40;

export function snackbarDuration(message: string, hasAction: boolean): number {
  if (hasAction) return ACTION_MS;
  return message.length <= SHORT_TEXT ? QUICK_MS : READ_MS;
}

// One per Screen; only the focused one shows, so tab screens kept alive in the
// background don't render a copy.
export function SnackbarHost() {
  const theme = useAppTheme();
  const focused = useIsFocused();
  const snackbar = useUiStore((s) => s.snackbar);
  const hide = useUiStore((s) => s.hideSnackbar);
  if (!focused) return null;
  return (
    <Snackbar
      key={snackbar?.id}
      visible={snackbar != null}
      onDismiss={hide}
      duration={snackbarDuration(snackbar?.message ?? '', snackbar?.action != null)}
      style={{ borderRadius: theme.radius.sm }}
      action={
        snackbar?.action
          ? {
              label: snackbar.action.label,
              onPress: snackbar.action.onPress,
              labelStyle: theme.typography['label-md'],
            }
          : undefined
      }>
      {snackbar?.message ?? ''}
    </Snackbar>
  );
}

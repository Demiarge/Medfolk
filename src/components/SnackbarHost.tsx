import { useIsFocused } from 'expo-router';
import { Snackbar } from 'react-native-paper';

import { useUiStore } from '@/state/ui-store';
import { useAppTheme } from '@/theme';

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
      duration={5000}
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

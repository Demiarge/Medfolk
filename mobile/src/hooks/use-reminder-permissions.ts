import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { exactAlarmsAllowed, notificationsGranted } from '@/features/reminders';

export type ReminderPermissions = {
  notifications: boolean | null;
  exact: boolean | null;
  refresh: () => void;
};

/** Re-checked whenever the app returns from the system settings screens. */
export function useReminderPermissions(): ReminderPermissions {
  const [state, setState] = useState<{ notifications: boolean | null; exact: boolean | null }>({
    notifications: null,
    exact: null,
  });
  const refresh = useCallback(() => {
    void Promise.all([notificationsGranted(), exactAlarmsAllowed()]).then(
      ([notifications, exact]) => setState({ notifications, exact }),
    );
  }, []);
  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);
  return { ...state, refresh };
}

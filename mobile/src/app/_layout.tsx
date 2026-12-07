import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import * as Notifications from 'expo-notifications';
import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { AppState, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { setProfileFilter } from '@/components/ProfileSwitcher';
import { PairConfirm } from '@/components/PairConfirm';
import { LockGate } from '@/features/AppLockUI';
import { RemovalPrompt } from '@/features/Holders';
import { SharePrompts } from '@/features/Sharing';
import { StartupError } from '@/components/StartupError';
import { db } from '@/db/client';
import migrations from '@/db/migrations/migrations';
import { startAppLock } from '@/features/app-lock';
import {
  ACTION_CALL_CLINIC,
  handleReminderAction,
  reminderProfileId,
  visitData,
} from '@/features/reminders';
import { bootstrap, refreshOutside } from '@/startup/bootstrap';
import { startInternetSync, stopInternetSync } from '@/sync/internet';
import { startWifiSync, stopWifiSync } from '@/sync/wifi';
import { AppThemeProvider } from '@/theme/AppThemeProvider';

void SplashScreen.preventAutoHideAsync();

function onReminderResponse(
  response: Notifications.NotificationResponse,
  router: ReturnType<typeof useRouter>,
) {
  const visit = visitData(response.notification.request.content);
  if (visit) {
    const call = response.actionIdentifier === ACTION_CALL_CLINIC ? '1' : undefined;
    if (visit.prescriptionId) {
      router.navigate({
        pathname: '/prescription/[id]',
        params: { id: visit.prescriptionId, profileId: visit.profileId, call },
      });
    } else if (call && visit.doctorId) {
      router.navigate({
        pathname: '/doctor/[id]',
        params: { id: visit.doctorId, profileId: visit.profileId, call },
      });
    } else {
      router.navigate({
        pathname: '/appointment/[id]',
        params: { id: visit.appointmentId, profileId: visit.profileId },
      });
    }
    void Notifications.clearLastNotificationResponseAsync();
    return;
  }
  if (response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
    // Tapping the reminder opens Today for that profile.
    const profileId = reminderProfileId(response);
    if (profileId) setProfileFilter(profileId);
    router.navigate('/');
  } else {
    void handleReminderAction(response);
  }
  void Notifications.clearLastNotificationResponseAsync();
}

function useReminderEvents(ready: boolean) {
  // The hook's router, not the global one: after an activity recreation (e.g. a
  // system font-size change) expo-router's global router stays unbound.
  const router = useRouter();
  useEffect(() => {
    if (!ready) return;
    const last = Notifications.getLastNotificationResponse();
    if (last) onReminderResponse(last, router);
    const responses = Notifications.addNotificationResponseReceivedListener((r) =>
      onReminderResponse(r, router),
    );
    void startWifiSync();
    startInternetSync();
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refreshOutside();
        void startWifiSync();
        startInternetSync();
      } else if (state === 'background') {
        stopWifiSync();
        stopInternetSync();
      }
    });
    return () => {
      responses.remove();
      appState.remove();
    };
  }, [ready, router]);
}

type BootState = { status: 'pending' } | { status: 'ready' } | { status: 'failed'; error: Error };

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });
  const migration = useMigrations(db, migrations);
  const [boot, setBoot] = useState<BootState>({ status: 'pending' });

  useEffect(() => {
    if (!migration.success) return;
    let cancelled = false;
    bootstrap().then(
      () => {
        if (cancelled) return;
        startAppLock();
        setBoot({ status: 'ready' });
      },
      (error: unknown) =>
        !cancelled &&
        setBoot({
          status: 'failed',
          error: error instanceof Error ? error : new Error(String(error)),
        }),
    );
    return () => {
      cancelled = true;
    };
  }, [migration.success]);

  // don't block startup on fonts; fall back to the system font
  const fontsDone = fontsLoaded || fontError != null;
  const failure = migration.error ?? (boot.status === 'failed' ? boot.error : undefined);
  const ready = fontsDone && (boot.status === 'ready' || failure !== undefined);

  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);
  useReminderEvents(boot.status === 'ready');

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={styles.root}>
      <AppThemeProvider>
        {failure ? (
          <StartupError error={failure} />
        ) : (
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen
              name="photos/[ownerId]"
              options={{ animation: 'fade', presentation: 'fullScreenModal' }}
            />
          </Stack>
        )}
        {failure ? null : <PairConfirm />}
        {failure ? null : <SharePrompts />}
        {failure ? null : <RemovalPrompt />}
        {failure ? null : <LockGate />}
      </AppThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});

import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { StartupError } from '@/components/StartupError';
import { db } from '@/db/client';
import migrations from '@/db/migrations/migrations';
import { bootstrap } from '@/startup/bootstrap';
import { AppThemeProvider } from '@/theme/AppThemeProvider';

void SplashScreen.preventAutoHideAsync();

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
      () => !cancelled && setBoot({ status: 'ready' }),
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

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={styles.root}>
      <AppThemeProvider>
        {failure ? (
          <StartupError error={failure} />
        ) : (
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="settings" />
          </Stack>
        )}
      </AppThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});

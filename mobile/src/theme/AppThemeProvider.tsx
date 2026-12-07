import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { ThemeProvider } from 'expo-router';
import { NavigationBar } from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo, type ComponentProps, type ReactNode } from 'react';
import { Appearance, useColorScheme } from 'react-native';
import { PaperProvider } from 'react-native-paper';

import { useSettingsStore } from '@/state/settings-store';

import { buildNavigationTheme } from './navigation';
import { darkTheme, lightTheme } from './theme';

type PaperIconProps = {
  name: string;
  color?: string;
  size: number;
};

// Paper calls this as a plain function, not a component. Keep React Compiler
// off it, or its injected hook throws "Invalid hook call".
function renderPaperIcon({ name, color, size }: PaperIconProps) {
  'use no memo';
  return (
    <MaterialCommunityIcons
      name={name as ComponentProps<typeof MaterialCommunityIcons>['name']}
      color={color}
      size={size}
    />
  );
}

const paperSettings = { icon: renderPaperIcon };

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const appearance = useSettingsStore((s) => s.settings.appearance);
  const systemScheme = useColorScheme();

  // so native pickers and dialogs follow the in-app theme
  useEffect(() => {
    Appearance.setColorScheme(appearance === 'system' ? 'auto' : appearance);
  }, [appearance]);

  const dark = appearance === 'system' ? systemScheme === 'dark' : appearance === 'dark';
  const theme = dark ? darkTheme : lightTheme;
  const navigationTheme = useMemo(() => buildNavigationTheme(theme), [theme]);

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(theme.colors.background);
  }, [theme]);

  return (
    <PaperProvider theme={theme} settings={paperSettings}>
      <ThemeProvider value={navigationTheme}>
        <StatusBar style={dark ? 'light' : 'dark'} />
        <NavigationBar style={dark ? 'light' : 'dark'} />
        {children}
      </ThemeProvider>
    </PaperProvider>
  );
}

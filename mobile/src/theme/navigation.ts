// card = page color, otherwise the stock dark theme paints headers gray.
import { DarkTheme, DefaultTheme, type Theme } from 'expo-router';

import { fontFamilies } from './tokens';
import type { AppTheme } from './theme';

export function buildNavigationTheme(theme: AppTheme): Theme {
  const base = theme.dark ? DarkTheme : DefaultTheme;
  return {
    ...base,
    dark: theme.dark,
    colors: {
      primary: theme.colors.primary,
      background: theme.colors.background,
      card: theme.colors.background,
      text: theme.colors.onSurface,
      border: theme.colors.outlineVariant,
      notification: theme.colors.error,
    },
    fonts: {
      regular: { fontFamily: fontFamilies[400], fontWeight: '400' },
      medium: { fontFamily: fontFamilies[500], fontWeight: '500' },
      bold: { fontFamily: fontFamilies[600], fontWeight: '600' },
      heavy: { fontFamily: fontFamilies[700], fontWeight: '700' },
    },
  };
}

import type { TextStyle } from 'react-native';
import { configureFonts, MD3DarkTheme, MD3LightTheme, type MD3Theme } from 'react-native-paper';

import {
  darkColors,
  fontFamilies,
  lightColors,
  motion,
  opacity,
  radius,
  sizes,
  spacing,
  typeScale,
  type ColorTokens,
  type ProfileColor,
  type TypeScaleToken,
  type TypeToken,
} from './tokens';

export function withAlpha(hex: string, alpha: number): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) throw new Error(`withAlpha needs #RRGGBB, got ${hex}`);
  const a = Math.round(Math.min(1, Math.max(0, alpha)) * 255);
  return `${hex}${a.toString(16).padStart(2, '0').toUpperCase()}`;
}

export type AppExtraColors = {
  surfaceRaised: string;
  surfacePressed: string;
  success: string;
  successContainer: string;
  onSuccessContainer: string;
  warning: string;
  warningContainer: string;
  onWarningContainer: string;
  info: string;
  infoContainer: string;
  onInfoContainer: string;
  profile: Record<ProfileColor, string>;
  onProfile: string;
  accent: string;
  ripple: string;
};

export type AppTypography = Record<TypeScaleToken, TextStyle>;

export type AppTheme = Omit<MD3Theme, 'colors'> & {
  colors: MD3Theme['colors'] & AppExtraColors;
  spacing: typeof spacing;
  radius: typeof radius;
  sizes: typeof sizes;
  typography: AppTypography;
  motion: typeof motion;
  opacity: typeof opacity;
};

function textStyle(token: TypeToken): TextStyle {
  return {
    fontFamily: fontFamilies[token.fontWeight],
    fontWeight: String(token.fontWeight) as TextStyle['fontWeight'],
    fontSize: token.fontSize,
    lineHeight: token.lineHeight,
    letterSpacing: token.letterSpacing,
    ...(token.tabularNums ? { fontVariant: ['tabular-nums'] as TextStyle['fontVariant'] } : {}),
  };
}

export function buildTypography(): AppTypography {
  const entries = Object.entries(typeScale) as [TypeScaleToken, TypeToken][];
  return Object.fromEntries(
    entries.map(([key, token]) => [key, textStyle(token)]),
  ) as AppTypography;
}

type PaperFontWeight = MD3Theme['fonts']['bodyLarge']['fontWeight'];

// Each Inter weight is its own font family on Android, so every variant needs a full entry.
function paperFont(token: TypeToken, weight: TypeToken['fontWeight'] = token.fontWeight) {
  return {
    fontFamily: fontFamilies[weight],
    fontWeight: String(weight) as PaperFontWeight,
    fontSize: token.fontSize,
    lineHeight: token.lineHeight,
    letterSpacing: token.letterSpacing,
  };
}

export function buildPaperFonts(): MD3Theme['fonts'] {
  const display = paperFont(typeScale['headline-display']);
  return configureFonts({
    config: {
      displayLarge: display,
      displayMedium: display,
      displaySmall: display,
      headlineLarge: display,
      headlineMedium: paperFont(typeScale['headline-lg']),
      headlineSmall: paperFont(typeScale['headline-md']),
      titleLarge: paperFont(typeScale['headline-md']),
      titleMedium: paperFont(typeScale['body-lg'], 600),
      titleSmall: paperFont(typeScale['body-md'], 600),
      bodyLarge: paperFont(typeScale['body-lg']),
      bodyMedium: paperFont(typeScale['body-md']),
      bodySmall: paperFont(typeScale['body-sm']),
      labelLarge: paperFont(typeScale['label-lg']),
      labelMedium: paperFont(typeScale['label-md']),
      labelSmall: paperFont(typeScale['label-sm']),
    },
  });
}

function paperColors(t: ColorTokens, base: MD3Theme['colors']): AppTheme['colors'] {
  return {
    ...base,
    primary: t.primary,
    onPrimary: t.onPrimary,
    primaryContainer: t.primary,
    onPrimaryContainer: t.onPrimary,
    secondary: t.onSurfaceVariant,
    onSecondary: t.background,
    secondaryContainer: t.surfacePressed,
    onSecondaryContainer: t.onSurface,
    tertiary: t.info,
    onTertiary: t.background,
    tertiaryContainer: t.infoContainer,
    onTertiaryContainer: t.onInfoContainer,
    background: t.background,
    onBackground: t.onSurface,
    surface: t.background,
    onSurface: t.onSurface,
    surfaceVariant: t.surface,
    onSurfaceVariant: t.onSurfaceVariant,
    surfaceDisabled: withAlpha(t.onSurface, 0.12),
    onSurfaceDisabled: withAlpha(t.onSurface, opacity.disabled),
    outline: t.outline,
    outlineVariant: t.outlineVariant,
    error: t.error,
    onError: t.background,
    errorContainer: t.errorContainer,
    onErrorContainer: t.onErrorContainer,
    inverseSurface: t.primary,
    inverseOnSurface: t.onPrimary,
    inversePrimary: t.onPrimary,
    backdrop: t.scrim,
    scrim: t.scrim,
    // no shadows anywhere
    shadow: 'transparent',
    elevation: {
      level0: 'transparent',
      level1: t.surface,
      level2: t.surfaceRaised,
      level3: t.surfaceRaised,
      level4: t.surfaceRaised,
      level5: t.surfaceRaised,
    },
    surfaceRaised: t.surfaceRaised,
    surfacePressed: t.surfacePressed,
    success: t.success,
    successContainer: t.successContainer,
    onSuccessContainer: t.onSuccessContainer,
    warning: t.warning,
    warningContainer: t.warningContainer,
    onWarningContainer: t.onWarningContainer,
    info: t.info,
    infoContainer: t.infoContainer,
    onInfoContainer: t.onInfoContainer,
    profile: {
      sky: t.profileSky,
      pink: t.profilePink,
      teal: t.profileTeal,
      violet: t.profileViolet,
      orange: t.profileOrange,
      sand: t.profileSand,
    },
    onProfile: t.onProfile,
    accent: t.accent,
    ripple: withAlpha(t.onSurface, opacity.ripple),
  };
}

function buildTheme(dark: boolean): AppTheme {
  const base = dark ? MD3DarkTheme : MD3LightTheme;
  return {
    ...base,
    dark,
    mode: 'exact',
    // MD3 card radius = 3 * roundness. Other components set borderRadius themselves.
    roundness: radius.md / 3,
    colors: paperColors(dark ? darkColors : lightColors, base.colors),
    fonts: buildPaperFonts(),
    spacing,
    radius,
    sizes,
    typography: buildTypography(),
    motion,
    opacity,
  };
}

export const lightTheme: AppTheme = buildTheme(false);
export const darkTheme: AppTheme = buildTheme(true);

// The only place raw style values live; everything else reads the theme.

export const lightColors = {
  primary: '#171717',
  onPrimary: '#FAFAFA',
  background: '#FFFFFF',
  surface: '#F5F5F5',
  surfaceRaised: '#FFFFFF',
  surfacePressed: '#EBEBEB',
  onSurface: '#0A0A0A',
  onSurfaceVariant: '#525252',
  outline: '#858585',
  outlineVariant: '#E5E5E5',
  scrim: '#00000052',
  success: '#15803D',
  successContainer: '#DCFCE7',
  onSuccessContainer: '#14532D',
  warning: '#B45309',
  warningContainer: '#FEF3C7',
  onWarningContainer: '#78350F',
  error: '#B91C1C',
  errorContainer: '#FEE2E2',
  onErrorContainer: '#7F1D1D',
  info: '#1D4ED8',
  infoContainer: '#DBEAFE',
  onInfoContainer: '#1E3A8A',
  profileSky: '#0369A1',
  profilePink: '#BE185D',
  profileTeal: '#0F766E',
  profileViolet: '#6D28D9',
  profileOrange: '#C2410C',
  profileSand: '#7C5E43',
  onProfile: '#FFFFFF',
  accent: '#5DADE2',
} as const;

export type ColorTokens = { [K in keyof typeof lightColors]: string };

export const darkColors: ColorTokens = {
  primary: '#EDEDED',
  onPrimary: '#000000',
  background: '#000000',
  surface: '#121212',
  surfaceRaised: '#1C1C1C',
  surfacePressed: '#262626',
  onSurface: '#EDEDED',
  onSurfaceVariant: '#A3A3A3',
  outline: '#737373',
  outlineVariant: '#2E2E2E',
  scrim: '#000000B3',
  success: '#4ADE80',
  successContainer: '#052E16',
  onSuccessContainer: '#86EFAC',
  warning: '#FBBF24',
  warningContainer: '#451A03',
  onWarningContainer: '#FCD34D',
  error: '#F87171',
  errorContainer: '#450A0A',
  onErrorContainer: '#FCA5A5',
  info: '#60A5FA',
  infoContainer: '#172554',
  onInfoContainer: '#93C5FD',
  profileSky: '#38BDF8',
  profilePink: '#F472B6',
  profileTeal: '#2DD4BF',
  profileViolet: '#A78BFA',
  profileOrange: '#FB923C',
  profileSand: '#D1BDA9',
  onProfile: '#000000',
  // same in both themes
  accent: '#5DADE2',
};

export { PROFILE_COLORS, type ProfileColor } from '../domain/constants';

// Photo viewer is black in both themes.
export const PHOTO_VIEWER_BACKGROUND = '#000000';
export const PHOTO_VIEWER_FOREGROUND = darkColors.onSurface;
// A4 in points (72 per inch). expo-print's own default is US Letter.
export const A4_POINTS = { width: 595, height: 842 } as const;
export const PAPER = '#FFFFFF';
// Never invert the QR code; a lot of scanners can't read it.
export const QR_TILE = { background: '#FFFFFF', foreground: '#000000' } as const;

export const fontFamilies = {
  400: 'Inter_400Regular',
  500: 'Inter_500Medium',
  600: 'Inter_600SemiBold',
  700: 'Inter_700Bold',
} as const;
export type FontWeightToken = keyof typeof fontFamilies;

export type TypeToken = {
  fontSize: number;
  lineHeight: number;
  fontWeight: FontWeightToken;
  letterSpacing: number;
  tabularNums?: true;
};

export const typeScale = {
  'headline-display': { fontSize: 32, lineHeight: 46, fontWeight: 700, letterSpacing: 0 },
  'headline-lg': { fontSize: 24, lineHeight: 34, fontWeight: 700, letterSpacing: 0 },
  'headline-md': { fontSize: 20, lineHeight: 28, fontWeight: 600, letterSpacing: 0.1 },
  'body-lg': { fontSize: 18, lineHeight: 26, fontWeight: 400, letterSpacing: 0.2 },
  'body-md': { fontSize: 16, lineHeight: 24, fontWeight: 400, letterSpacing: 0.2 },
  'body-sm': { fontSize: 14, lineHeight: 20, fontWeight: 500, letterSpacing: 0.3 },
  'label-lg': { fontSize: 18, lineHeight: 26, fontWeight: 600, letterSpacing: 0.3 },
  'label-md': { fontSize: 16, lineHeight: 24, fontWeight: 600, letterSpacing: 0.3 },
  'label-sm': { fontSize: 14, lineHeight: 20, fontWeight: 600, letterSpacing: 0.4 },
  'number-lg': {
    fontSize: 32,
    lineHeight: 40,
    fontWeight: 700,
    letterSpacing: 0,
    tabularNums: true,
  },
  'number-md': {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: 600,
    letterSpacing: 0.2,
    tabularNums: true,
  },
} as const satisfies Record<string, TypeToken>;
export type TypeScaleToken = keyof typeof typeScale;

export const radius = {
  none: 0,
  sm: 8,
  md: 12,
  lg: 14,
  xl: 16,
  full: 9999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export const sizes = {
  touchTarget: 48,
  mainAction: 56,
  listRow: 64,
  listRowWithSubtitle: 72,
  priceRow: 72,
  topAppBar: 64,
  navBar: 80,
  navIndicatorWidth: 64,
  navIndicatorHeight: 32,
  icon: 24,
  iconInChip: 18,
  iconEmptyState: 48,
  stroke: 1,
  strokeFocused: 2,
  doseBar: 4,
  todayRing: 2,
  meter: 8,
  statusChip: 32,
  filterChip: 40,
  filterChipDot: 12,
  choiceTile: 56,
  avatarDot: 16,
  avatarCard: 24,
  avatarAppBar: 32,
  avatarList: 40,
  avatarProfile: 72,
  doseCardPhoto: 56,
  photoThumb: 96,
  calendarDot: 6,
  calendarDaySelected: 36,
  calendarCellHeight: 56,
  keypadKey: 72,
  pinDot: 16,
  qrCode: 240,
  sheetHandleWidth: 32,
  sheetHandleHeight: 4,
  progressBar: 4,
  notificationIcon: 24,
} as const;

export const motion = {
  takenCheckMs: 150,
  takenCheckFromScale: 0.8,
} as const;

export const opacity = {
  disabled: 0.38,
  ripple: 0.12,
} as const;

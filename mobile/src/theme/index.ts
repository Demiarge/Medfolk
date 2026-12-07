import { useTheme } from 'react-native-paper';

import type { AppTheme } from './theme';

export { darkTheme, lightTheme, withAlpha, type AppTheme } from './theme';
export { buildNavigationTheme } from './navigation';
export { icons, medicineTypeIcons, type IconKey, type IconName } from './icons';
export {
  A4_POINTS,
  PAPER,
  PHOTO_VIEWER_BACKGROUND,
  PHOTO_VIEWER_FOREGROUND,
  QR_TILE,
  type TypeScaleToken,
} from './tokens';

export const useAppTheme = (): AppTheme => useTheme<AppTheme>();

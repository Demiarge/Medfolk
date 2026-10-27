import { Text, type TextProps } from 'react-native';

import { useAppTheme, type AppTheme, type TypeScaleToken } from '@/theme';

export type TextTone =
  'default' | 'variant' | 'onPrimary' | 'success' | 'warning' | 'error' | 'info';

function toneColor(theme: AppTheme, tone: TextTone): string {
  switch (tone) {
    case 'default':
      return theme.colors.onSurface;
    case 'variant':
      return theme.colors.onSurfaceVariant;
    case 'onPrimary':
      return theme.colors.onPrimary;
    case 'success':
      return theme.colors.success;
    case 'warning':
      return theme.colors.warning;
    case 'error':
      return theme.colors.error;
    case 'info':
      return theme.colors.info;
  }
}

export type AppTextProps = TextProps & {
  variant?: TypeScaleToken;
  tone?: TextTone;
};

export function AppText({ variant = 'body-lg', tone = 'default', style, ...rest }: AppTextProps) {
  const theme = useAppTheme();
  return (
    <Text style={[theme.typography[variant], { color: toneColor(theme, tone) }, style]} {...rest} />
  );
}

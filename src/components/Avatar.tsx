import { StyleSheet, View } from 'react-native';

import type { ProfileColor } from '@/domain/constants';
import { initial } from '@/domain/text';
import { useAppTheme, type TypeScaleToken } from '@/theme';

import { AppText } from './AppText';

export type AvatarSize = 'card' | 'appBar' | 'list' | 'profile';

const LETTER: Record<AvatarSize, TypeScaleToken> = {
  card: 'label-sm',
  appBar: 'label-sm',
  list: 'label-md',
  profile: 'headline-lg',
};

type AvatarProps = { name: string; color: ProfileColor; size?: AvatarSize };

export function Avatar({ name, color, size = 'list' }: AvatarProps) {
  const theme = useAppTheme();
  const px = {
    card: theme.sizes.avatarCard,
    appBar: theme.sizes.avatarAppBar,
    list: theme.sizes.avatarList,
    profile: theme.sizes.avatarProfile,
  }[size];
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.circle,
        {
          width: px,
          height: px,
          borderRadius: theme.radius.full,
          backgroundColor: theme.colors.profile[color],
        },
      ]}>
      <AppText
        variant={LETTER[size]}
        maxFontSizeMultiplier={1.2}
        style={{ color: theme.colors.onProfile }}>
        {initial(name)}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});

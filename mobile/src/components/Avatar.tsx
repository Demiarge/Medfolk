import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import type { Avatar as AvatarValue } from '@/domain/avatars';
import { photoUri } from '@/features/photos';
import { useAppTheme, type TypeScaleToken } from '@/theme';

import { AppText } from './AppText';

export type AvatarSize = 'dot' | 'card' | 'appBar' | 'list' | 'profile';

const EMOJI: Record<AvatarSize, TypeScaleToken> = {
  dot: 'body-sm',
  card: 'body-sm',
  appBar: 'body-lg',
  list: 'headline-lg',
  profile: 'headline-display',
};

/** `uri` previews a picked photo that isn't saved yet. */
type AvatarProps = {
  name: string;
  avatar: AvatarValue | { kind: 'uri'; uri: string };
  size?: AvatarSize;
};

/** A profile's emoji on a theme-gray circle, or its photo. */
export function Avatar({ avatar, size = 'list' }: AvatarProps) {
  const theme = useAppTheme();
  const px = {
    dot: theme.sizes.avatarDot,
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
          backgroundColor: theme.colors.surfacePressed,
        },
      ]}>
      {avatar.kind !== 'emoji' ? (
        <Image
          source={{ uri: avatar.kind === 'uri' ? avatar.uri : photoUri(avatar.fileName) }}
          contentFit="cover"
          style={StyleSheet.absoluteFill}
        />
      ) : (
        // Emoji keep their own size; scaling them with the system font would overflow the circle.
        <AppText
          variant={EMOJI[size]}
          maxFontSizeMultiplier={1}
          style={size === 'dot' ? { lineHeight: px } : undefined}>
          {avatar.emoji}
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});

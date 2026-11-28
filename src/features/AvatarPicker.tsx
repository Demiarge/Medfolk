import { Pressable, StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppText } from '@/components/AppText';
import { PROFILE_EMOJIS } from '@/domain/avatars';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

import { pickPhoto, type PickedPhoto } from './photos';

type AvatarPickerProps = {
  /** The emoji that is chosen now, if the picture is an emoji. */
  selected: string | null;
  onEmoji: (emoji: string) => void;
  onPhoto: (picked: PickedPhoto) => void;
};

/** Emoji grid plus camera and gallery buttons. */
export function AvatarPicker({ selected, onEmoji, onPhoto }: AvatarPickerProps) {
  const theme = useAppTheme();

  const pick = async (source: 'camera' | 'gallery') => {
    const result = await pickPhoto(source);
    if (result === 'denied') showSnackbar(strings.photos.cameraDenied);
    else if (result !== 'cancelled') onPhoto(result);
  };

  return (
    <View style={{ gap: theme.spacing.md }}>
      <View style={[styles.grid, { gap: theme.spacing.sm }]}>
        {PROFILE_EMOJIS.map((emoji, i) => {
          const on = emoji === selected;
          return (
            <Pressable
              key={emoji}
              onPress={() => onEmoji(emoji)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={strings.a11y.profileEmoji(i + 1)}
              android_ripple={{ color: theme.colors.ripple }}
              style={[
                styles.center,
                {
                  width: theme.sizes.touchTarget,
                  height: theme.sizes.touchTarget,
                  borderRadius: theme.radius.full,
                  backgroundColor: theme.colors.surfacePressed,
                  borderWidth: on ? theme.sizes.todayRing : theme.sizes.stroke,
                  borderColor: on ? theme.colors.primary : theme.colors.outlineVariant,
                },
              ]}>
              <AppText variant="headline-md" maxFontSizeMultiplier={1}>
                {emoji}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      <View style={[styles.grid, { gap: theme.spacing.sm }]}>
        <AppButton
          variant="secondary"
          icon={icons.camera}
          label={strings.photos.camera}
          onPress={() => void pick('camera')}
        />
        <AppButton
          variant="secondary"
          icon={icons.gallery}
          label={strings.photos.gallery}
          onPress={() => void pick('gallery')}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  center: { alignItems: 'center', justifyContent: 'center' },
});

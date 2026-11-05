import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { PhotoOwnerType } from '@/domain/constants';
import { usePhotos } from '@/db/queries';
import { photoUri, pickPhoto, savePhoto, type PickedPhoto } from '@/features/photos';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

import { AppIcon } from './AppIcon';
import { AppText } from './AppText';
import { ListRow } from './ListRow';
import { Sheet } from './Sheet';

function AddTile({ onPress }: { onPress: () => void }) {
  const theme = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={strings.photos.add}
      android_ripple={{ color: theme.colors.ripple }}
      style={[
        styles.center,
        {
          width: theme.sizes.photoThumb,
          height: theme.sizes.photoThumb,
          borderRadius: theme.radius.sm,
          borderWidth: theme.sizes.stroke,
          borderStyle: 'dashed',
          borderColor: theme.colors.outline,
          gap: theme.spacing.xs,
        },
      ]}>
      <AppIcon name={icons.addPhoto} color={theme.colors.onSurfaceVariant} />
      <AppText variant="body-sm" tone="variant" numberOfLines={2} style={styles.text}>
        {strings.photos.add}
      </AppText>
    </Pressable>
  );
}

function Thumb({
  uri,
  label,
  onPress,
  removable,
}: {
  uri: string;
  label: string;
  onPress?: () => void;
  removable?: boolean;
}) {
  const theme = useAppTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="imagebutton" accessibilityLabel={label}>
      <Image
        source={{ uri }}
        contentFit="cover"
        style={{
          width: theme.sizes.photoThumb,
          height: theme.sizes.photoThumb,
          borderRadius: theme.radius.sm,
          borderWidth: theme.sizes.stroke,
          borderColor: theme.colors.outlineVariant,
        }}
      />
      {removable ? (
        <View
          style={[
            styles.badge,
            styles.center,
            {
              top: theme.spacing.xs,
              right: theme.spacing.xs,
              width: theme.sizes.icon,
              height: theme.sizes.icon,
              borderRadius: theme.radius.full,
              backgroundColor: theme.colors.primary,
            },
          ]}>
          <AppIcon
            name={icons.close}
            size={theme.sizes.iconInChip}
            color={theme.colors.onPrimary}
          />
        </View>
      ) : null}
    </Pressable>
  );
}

function SourceSheet({
  visible,
  onDismiss,
  onPicked,
}: {
  visible: boolean;
  onDismiss: () => void;
  onPicked: (photo: PickedPhoto) => void;
}) {
  const pick = async (source: 'camera' | 'gallery') => {
    onDismiss();
    const result = await pickPhoto(source);
    if (result === 'denied') {
      showSnackbar(strings.photos.cameraDenied, {
        label: strings.common.openSettings,
        onPress: () => void Linking.openSettings(),
      });
    } else if (result !== 'cancelled') {
      onPicked(result);
    }
  };
  return (
    <Sheet visible={visible} onDismiss={onDismiss} title={strings.photos.add}>
      <View>
        <ListRow
          icon={icons.camera}
          title={strings.photos.camera}
          onPress={() => void pick('camera')}
        />
        <ListRow
          icon={icons.gallery}
          title={strings.photos.gallery}
          onPress={() => void pick('gallery')}
        />
      </View>
    </Sheet>
  );
}

type PhotoStripProps = {
  ownerType: PhotoOwnerType;
  ownerId: string;
  profileId: string;
};

/** Saved photos of a medicine or a profile's prescriptions. */
export function PhotoStrip({ ownerType, ownerId, profileId }: PhotoStripProps) {
  const router = useRouter();
  const theme = useAppTheme();
  const photos = usePhotos(ownerId);
  const [choosing, setChoosing] = useState(false);

  const add = async (picked: PickedPhoto) => {
    try {
      await savePhoto({ picked, ownerType, ownerId, profileId });
    } catch {
      showSnackbar(strings.photos.failed);
    }
  };

  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: theme.spacing.sm }}>
        <AddTile onPress={() => setChoosing(true)} />
        {photos.map((photo, index) => (
          <Thumb
            key={photo.id}
            uri={photoUri(photo.fileName)}
            label={strings.a11y.photo(index + 1, photos.length)}
            onPress={() =>
              router.push({
                pathname: '/photos/[ownerId]',
                params: { ownerId, start: String(index) },
              })
            }
          />
        ))}
      </ScrollView>
      <SourceSheet visible={choosing} onDismiss={() => setChoosing(false)} onPicked={add} />
    </>
  );
}

type DraftPhotoStripProps = {
  photos: PickedPhoto[];
  onChange: (photos: PickedPhoto[]) => void;
};

/** Photos picked in the add-medicine form; saved once the medicine exists. */
export function DraftPhotoStrip({ photos, onChange }: DraftPhotoStripProps) {
  const theme = useAppTheme();
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: theme.spacing.sm }}>
        <AddTile onPress={() => setChoosing(true)} />
        {photos.map((photo, index) => (
          <Thumb
            key={photo.uri}
            uri={photo.uri}
            label={strings.photos.removeDraft(index + 1, photos.length)}
            onPress={() => onChange(photos.filter((p) => p !== photo))}
            removable
          />
        ))}
      </ScrollView>
      <SourceSheet
        visible={choosing}
        onDismiss={() => setChoosing(false)}
        onPicked={(p) => onChange([...photos, p])}
      />
    </>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  text: { textAlign: 'center' },
  badge: { position: 'absolute' },
});

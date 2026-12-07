import { useRouter, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Menu } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/AppText';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { IconButton } from '@/components/IconButton';
import { ZoomableImage } from '@/components/ZoomableImage';
import { usePhotos } from '@/db/queries';
import { deletePhoto, photoUri } from '@/features/photos';
import { strings } from '@/strings';
import { icons, PHOTO_VIEWER_BACKGROUND, PHOTO_VIEWER_FOREGROUND, useAppTheme } from '@/theme';

export default function PhotoViewerScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { ownerId, start } = useLocalSearchParams<{ ownerId: string; start?: string }>();
  const photos = usePhotos(ownerId).filter((p) => p.mimeType !== 'application/pdf');
  const [index, setIndex] = useState(Number(start ?? 0));
  const [zoomed, setZoomed] = useState(false);
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const current = photos[Math.min(index, photos.length - 1)];

  const light = PHOTO_VIEWER_FOREGROUND;

  return (
    <View style={[styles.fill, { backgroundColor: PHOTO_VIEWER_BACKGROUND }]}>
      <FlatList
        data={photos}
        keyExtractor={(p) => p.id}
        horizontal
        pagingEnabled
        scrollEnabled={!zoomed}
        initialScrollIndex={Math.min(index, Math.max(0, photos.length - 1))}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
        renderItem={({ item }) => (
          <View style={[styles.center, { width, height }]}>
            <ZoomableImage
              uri={photoUri(item.fileName)}
              width={width}
              height={height}
              onZoomChange={setZoomed}
            />
          </View>
        )}
      />
      <View
        style={[
          styles.bar,
          { paddingTop: insets.top + theme.spacing.sm, paddingHorizontal: theme.spacing.sm },
        ]}>
        <IconButton
          icon={icons.close}
          color={light}
          accessibilityLabel={strings.common.close}
          onPress={() => router.back()}
        />
        <AppText variant="label-md" style={{ color: light }}>
          {photos.length ? strings.photos.counter(index + 1, photos.length) : ''}
        </AppText>
        <Menu
          visible={menu}
          onDismiss={() => setMenu(false)}
          anchor={
            <IconButton
              icon={icons.dotsVertical}
              color={light}
              accessibilityLabel={strings.common.more}
              onPress={() => setMenu(true)}
            />
          }
          contentStyle={{ backgroundColor: theme.colors.surfaceRaised }}>
          <Menu.Item
            leadingIcon={icons.delete}
            title={strings.photos.delete}
            titleStyle={[theme.typography['body-lg'], { color: theme.colors.error }]}
            onPress={() => {
              setMenu(false);
              setConfirm(true);
            }}
          />
        </Menu>
      </View>
      <ConfirmDialog
        visible={confirm}
        title={strings.photos.deleteTitle}
        confirmLabel={strings.common.delete}
        destructive
        onDismiss={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          if (current) deletePhoto(current);
          if (photos.length <= 1) router.back();
          else setIndex((i) => Math.max(0, Math.min(i, photos.length - 2)));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});

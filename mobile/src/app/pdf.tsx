import { Directory, File, Paths } from 'expo-file-system';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
import { ActivityIndicator, PixelRatio, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppButton } from '@/components/AppButton';
import { AppText } from '@/components/AppText';
import { IconButton } from '@/components/IconButton';
import { PdfPages, type PdfPage } from '@/components/PdfPages';
import { strings } from '@/strings';
import { Net } from '@/sync/net';
import { icons, useAppTheme } from '@/theme';

// Pages are rendered sharper than the screen so zooming in stays readable.
const RENDER_SCALE = 2;
const MAX_RENDER_WIDTH = 2400;

/** Reads a PDF inside the app, scrolling from top to bottom, with Share. */
export default function PdfViewerScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { file, title } = useLocalSearchParams<{ file: string; title?: string }>();
  const [pages, setPages] = useState<PdfPage[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const dir = new Directory(Paths.cache, 'pdf-pages', String(Date.now()));
    const px = Math.min(
      MAX_RENDER_WIDTH,
      Math.round(PixelRatio.getPixelSizeForLayoutSize(width) * RENDER_SCALE),
    );
    let alive = true;
    const removeDir = () => {
      if (dir.exists) dir.delete();
    };
    Net.renderPdf(file, dir.uri, px)
      .then((result) => {
        if (alive) setPages(result);
        else removeDir();
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
      removeDir();
    };
    // Rendered once per opened file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const share = () =>
    void Sharing.shareAsync(file, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });

  const openElsewhere = () => {
    new File(file).preview({ mimeType: 'application/pdf' }).catch(share);
  };

  return (
    <View style={[styles.fill, { backgroundColor: theme.colors.background }]}>
      <View
        style={[
          styles.bar,
          {
            paddingTop: insets.top + theme.spacing.sm,
            paddingBottom: theme.spacing.sm,
            paddingHorizontal: theme.spacing.sm,
            gap: theme.spacing.sm,
          },
        ]}>
        <IconButton
          icon={icons.close}
          accessibilityLabel={strings.common.close}
          onPress={() => router.back()}
        />
        <View style={styles.fill}>
          <AppText variant="label-md" numberOfLines={1}>
            {title ?? ''}
          </AppText>
          {pages && pages.length > 1 ? (
            <AppText variant="body-sm" tone="variant">
              {strings.pdf.page(index + 1, pages.length)}
            </AppText>
          ) : null}
        </View>
        <IconButton icon={icons.share} accessibilityLabel={strings.pdf.share} onPress={share} />
      </View>
      {/* Gray behind the pages, so the edges of the white paper show. */}
      <View style={[styles.fill, { backgroundColor: theme.colors.surfacePressed }]}>
        {pages ? (
          <PdfPages pages={pages} bottomInset={insets.bottom} onPageChange={setIndex} />
        ) : (
          <View
            style={[
              styles.fill,
              styles.center,
              { gap: theme.spacing.base, padding: theme.spacing.base },
            ]}>
            {failed ? (
              <>
                <AppText variant="body-lg" style={styles.centerText}>
                  {strings.pdf.failed}
                </AppText>
                <AppButton label={strings.pdf.openElsewhere} onPress={openElsewhere} />
              </>
            ) : (
              <>
                <ActivityIndicator color={theme.colors.onSurface} />
                <AppText variant="body-lg">{strings.pdf.opening}</AppText>
              </>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  centerText: { textAlign: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center' },
});

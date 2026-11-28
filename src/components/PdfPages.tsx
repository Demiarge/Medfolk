import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View, type FlatList } from 'react-native';
import {
  GestureDetector,
  useNativeGesture,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withDecay,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { anchoredPosition, clamp, pageAt, stackPages } from '@/domain/pdf-pages';
import { strings } from '@/strings';
import { PAPER, useAppTheme } from '@/theme';

const MAX_ZOOM = 4;
const DOUBLE_TAP_ZOOM = 2.5;

export type PdfPage = { uri: string; width: number; height: number };

type PdfPagesProps = {
  pages: PdfPage[];
  bottomInset: number;
  onPageChange: (index: number) => void;
};

/** All pages in one scroll. Pinch or double-tap zooms the whole document. */
export function PdfPages(props: PdfPagesProps) {
  const [view, setView] = useState<{ width: number; height: number } | null>(null);
  return (
    <View
      style={styles.clip}
      onLayout={({ nativeEvent: { layout } }) =>
        setView({ width: layout.width, height: layout.height })
      }>
      {view ? <Pages {...props} view={view} /> : null}
    </View>
  );
}

function Pages({
  pages,
  bottomInset,
  onPageChange,
  view,
}: PdfPagesProps & { view: { width: number; height: number } }) {
  const theme = useAppTheme();
  const gap = theme.spacing.sm;
  const sheetWidth = view.width - 2 * gap;
  const { boxes, total: stacked } = stackPages(pages, sheetWidth, gap);
  const total = stacked + bottomInset;

  const list = useAnimatedRef<FlatList<PdfPage>>();
  const [zoomed, setZoomed] = useState(false);
  const [pinching, setPinching] = useState(false);
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const offset = useSharedValue(0);
  const startScale = useSharedValue(1);
  const startX = useSharedValue(0);
  const pointX = useSharedValue(0);
  const pointY = useSharedValue(0);
  const fingerX = useSharedValue(0);
  const fingerY = useSharedValue(0);
  const anchored = useSharedValue(false);

  const onScroll = useAnimatedScrollHandler((e) => {
    offset.set(e.contentOffset.y);
  });

  useAnimatedReaction(
    () => pageAt(boxes, offset.get(), view.height / scale.get(), total),
    (page, previous) => {
      if (page !== previous) scheduleOnRN(onPageChange, page);
    },
  );

  const holdPoint = (fx: number, fy: number) => {
    'worklet';
    cancelAnimation(x);
    pointX.set((fx - x.get()) / scale.get());
    pointY.set(offset.get() + fy / scale.get());
    fingerX.set(fx);
    fingerY.set(fy);
    anchored.set(true);
  };

  const moveToAnchor = (s: number) => {
    'worklet';
    const to = anchoredPosition(
      { x: pointX.get(), y: pointY.get() },
      { x: fingerX.get(), y: fingerY.get() },
      s,
      view,
      total,
    );
    x.set(to.x);
    scrollTo(list, 0, to.y, false);
  };

  useAnimatedReaction(
    () => scale.get(),
    (s, previous) => {
      if (previous != null && s !== previous && anchored.get()) moveToAnchor(s);
    },
  );

  const native = useNativeGesture({});

  const pinch = usePinchGesture({
    simultaneousWith: native,
    onActivate: (e) => {
      'worklet';
      cancelAnimation(scale);
      startScale.set(scale.get() / e.scale);
      holdPoint(e.focalX, e.focalY);
      scheduleOnRN(setPinching, true);
    },
    onUpdate: (e) => {
      'worklet';
      fingerX.set(e.focalX);
      fingerY.set(e.focalY);
      scale.set(clamp(startScale.get() * e.scale, 1, MAX_ZOOM));
      moveToAnchor(scale.get());
    },
    onDeactivate: () => {
      'worklet';
      if (scale.get() < 1.05) {
        scale.set(
          withTiming(1, undefined, (finished) => {
            if (finished) anchored.set(false);
          }),
        );
        scheduleOnRN(setZoomed, false);
      } else {
        anchored.set(false);
        scheduleOnRN(setZoomed, true);
      }
      scheduleOnRN(setPinching, false);
    },
  });

  // Up and down is the list's own scrolling; this only adds sideways.
  const pan = usePanGesture({
    enabled: zoomed && !pinching,
    activeOffsetX: [-theme.spacing.sm, theme.spacing.sm],
    maxPointers: 1,
    simultaneousWith: native,
    onActivate: (e) => {
      'worklet';
      cancelAnimation(x);
      startX.set(x.get() - e.translationX);
    },
    onUpdate: (e) => {
      'worklet';
      x.set(clamp(startX.get() + e.translationX, -(scale.get() - 1) * view.width, 0));
    },
    onDeactivate: (e) => {
      'worklet';
      x.set(
        withDecay({
          velocity: e.velocityX,
          clamp: [-(scale.get() - 1) * view.width, 0],
        }),
      );
    },
  });

  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    // No limit by default, so two quick flicks would count as a double tap.
    maxDistance: theme.spacing.base,
    simultaneousWith: native,
    onActivate: (e) => {
      'worklet';
      const next = scale.get() > 1 ? 1 : DOUBLE_TAP_ZOOM;
      holdPoint(e.x, e.y);
      scale.set(
        withTiming(next, undefined, (finished) => {
          if (finished) anchored.set(false);
        }),
      );
      scheduleOnRN(setZoomed, next > 1);
    },
  });

  const gestures = useSimultaneousGestures(pinch, pan, doubleTap);

  // The list gets shorter as it is scaled up, so it always fills exactly the screen and its own
  // scrolling still reaches both ends.
  const zoomStyle = useAnimatedStyle(() => ({
    height: view.height / scale.get(),
    transform: [{ translateX: x.get() }, { scale: scale.get() }],
  }));

  return (
    <GestureDetector gesture={gestures}>
      <View style={styles.clip}>
        <Animated.View style={[styles.topLeft, { width: view.width }, zoomStyle]}>
          <GestureDetector gesture={native}>
            <Animated.FlatList
              ref={list}
              data={pages}
              keyExtractor={(p) => p.uri}
              onScroll={onScroll}
              scrollEventThrottle={1}
              scrollEnabled={!pinching}
              getItemLayout={(_, i) => ({
                length: boxes[i]!.height + gap,
                offset: boxes[i]!.top,
                index: i,
              })}
              initialNumToRender={2}
              maxToRenderPerBatch={2}
              windowSize={3}
              contentContainerStyle={{ paddingTop: gap, paddingBottom: bottomInset }}
              renderItem={({ item, index }) => (
                <View
                  style={{
                    marginHorizontal: gap,
                    marginBottom: gap,
                    height: boxes[index]!.height,
                    backgroundColor: PAPER,
                  }}>
                  {/* Kept at full size so it stays sharp when zoomed; 16-bit saves half the memory. */}
                  <Image
                    source={{ uri: item.uri }}
                    allowDownscaling={false}
                    decodeFormat="rgb"
                    cachePolicy="none"
                    contentFit="fill"
                    accessible
                    accessibilityLabel={strings.pdf.page(index + 1, pages.length)}
                    style={StyleSheet.absoluteFill}
                  />
                </View>
              )}
            />
          </GestureDetector>
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  clip: { flex: 1, overflow: 'hidden' },
  topLeft: { transformOrigin: 'top left' },
});

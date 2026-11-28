import { Image } from 'expo-image';
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import type { Avatar as AvatarValue } from '@/domain/avatars';
import type { MedicineType } from '@/domain/constants';
import type { DoseState } from '@/domain/schedule';
import { strings } from '@/strings';
import { icons, medicineTypeIcons, useAppTheme } from '@/theme';

import { AppButton } from './AppButton';
import { AppIcon } from './AppIcon';
import { AppText } from './AppText';
import { Avatar } from './Avatar';
import { Card } from './Card';
import { StatusChip } from './StatusChip';

export type DoseCardModel = {
  key: string;
  kind: 'scheduled' | 'asNeeded';
  state: DoseState | null;
  name: string;
  title: string;
  detail: string;
  type: MedicineType;
  timeText?: string;
  takenText?: string;
  lastTakenText?: string;
  photoUri?: string;
  profile?: { name: string; avatar: AvatarValue };
  a11yLabel: string;
};

type DoseCardProps = {
  model: DoseCardModel;
  animateCheck?: boolean;
  onOpen: () => void;
  onTaken: () => void;
  onSkip: () => void;
  onUndo: () => void;
};

function TakenLine({ text, animate }: { text: string; animate: boolean }) {
  const theme = useAppTheme();
  const scale = useSharedValue(animate ? theme.motion.takenCheckFromScale : 1);
  useEffect(() => {
    if (animate) {
      scale.value = withTiming(1, {
        duration: theme.motion.takenCheckMs,
        reduceMotion: ReduceMotion.System,
      });
    }
  }, [animate, scale, theme.motion.takenCheckMs]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <View style={[styles.row, { gap: theme.spacing.xs }]}>
      <Animated.View style={style}>
        <AppIcon name={icons.taken} color={theme.colors.success} />
      </Animated.View>
      <AppText variant="label-md" tone="success" style={styles.flex}>
        {text}
      </AppText>
    </View>
  );
}

export function DoseCard({ model, animateCheck, onOpen, onTaken, onSkip, onUndo }: DoseCardProps) {
  const theme = useAppTheme();
  const { state } = model;
  const bar =
    state === 'due' ? theme.colors.warning : state === 'missed' ? theme.colors.error : null;

  return (
    <Card
      style={{
        marginBottom: theme.spacing.md,
        paddingLeft: theme.spacing.base + (bar ? theme.sizes.doseBar : 0),
      }}>
      {bar ? (
        <View
          style={[styles.bar, { width: theme.sizes.doseBar, backgroundColor: bar }]}
          accessibilityElementsHidden
        />
      ) : null}

      {/* One TalkBack element for the dose; the buttons below stay separately reachable. */}
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={model.a11yLabel}
        android_ripple={{ color: theme.colors.ripple }}>
        {model.profile ? (
          <View style={[styles.row, { gap: theme.spacing.sm, marginBottom: theme.spacing.sm }]}>
            <Avatar name={model.profile.name} avatar={model.profile.avatar} size="card" />
            <AppText variant="label-sm" tone="variant">
              {model.profile.name}
            </AppText>
          </View>
        ) : null}

        <View style={[styles.row, styles.top, { gap: theme.spacing.md }]}>
          {model.photoUri ? (
            <Image
              source={{ uri: model.photoUri }}
              style={{
                width: theme.sizes.doseCardPhoto,
                height: theme.sizes.doseCardPhoto,
                borderRadius: theme.radius.sm,
                borderWidth: theme.sizes.stroke,
                borderColor: theme.colors.outlineVariant,
              }}
              contentFit="cover"
              accessible={false}
            />
          ) : (
            <View
              style={[
                styles.center,
                {
                  width: theme.sizes.doseCardPhoto,
                  height: theme.sizes.doseCardPhoto,
                  borderRadius: theme.radius.sm,
                  backgroundColor: theme.colors.surfacePressed,
                },
              ]}>
              <AppIcon name={medicineTypeIcons[model.type]} color={theme.colors.onSurfaceVariant} />
            </View>
          )}
          <View style={[styles.flex, { gap: theme.spacing.xs }]}>
            <AppText variant="headline-md">{model.title}</AppText>
            <AppText variant="body-md" tone="variant">
              {model.detail}
            </AppText>
            {model.kind === 'scheduled' ? (
              <View style={[styles.row, styles.wrap, { gap: theme.spacing.sm }]}>
                {model.timeText ? (
                  <AppText variant="body-sm" tone="variant" style={styles.flex}>
                    {model.timeText}
                  </AppText>
                ) : null}
                {state === 'due' ? <StatusChip kind="due" label={strings.status.due} /> : null}
                {state === 'missed' ? (
                  <StatusChip kind="missed" label={strings.status.missed} />
                ) : null}
                {state === 'skipped' ? (
                  <StatusChip kind="skipped" label={strings.status.skipped} />
                ) : null}
              </View>
            ) : (
              <AppText variant="body-sm" tone="variant">
                {model.lastTakenText}
              </AppText>
            )}
          </View>
        </View>
      </Pressable>

      <View style={{ marginTop: theme.spacing.base, gap: theme.spacing.md }}>
        {state === 'taken' && model.takenText ? (
          <View style={[styles.row, { gap: theme.spacing.sm }]}>
            <View style={styles.flex}>
              <TakenLine text={model.takenText} animate={!!animateCheck} />
            </View>
            <AppButton
              variant="text"
              label={strings.common.undo}
              accessibilityLabel={strings.a11y.undo(model.name)}
              onPress={onUndo}
            />
          </View>
        ) : null}

        {state === 'skipped' ? (
          <View style={styles.end}>
            <AppButton
              variant="text"
              label={strings.common.undo}
              accessibilityLabel={strings.a11y.undo(model.name)}
              onPress={onUndo}
            />
          </View>
        ) : null}

        {state === 'upcoming' ? (
          <AppButton
            variant="secondary"
            icon={icons.check}
            label={strings.actions.taken}
            accessibilityLabel={strings.a11y.markTaken(model.name)}
            onPress={onTaken}
          />
        ) : null}

        {state === 'due' || state === 'missed' ? (
          <View style={[styles.row, { gap: theme.spacing.md }]}>
            <View style={styles.flex}>
              <AppButton
                variant="secondary"
                label={strings.actions.skip}
                accessibilityLabel={strings.a11y.skip(model.name)}
                onPress={onSkip}
                fullWidth
              />
            </View>
            <View style={styles.flex}>
              <AppButton
                variant="primary"
                icon={icons.check}
                label={state === 'missed' ? strings.actions.takeNow : strings.actions.taken}
                accessibilityLabel={
                  state === 'missed'
                    ? strings.a11y.takeNow(model.name)
                    : strings.a11y.markTaken(model.name)
                }
                onPress={onTaken}
                fullWidth
              />
            </View>
          </View>
        ) : null}

        {model.kind === 'asNeeded' ? (
          <AppButton
            variant="primary"
            icon={icons.check}
            label={strings.actions.takeOne}
            accessibilityLabel={strings.a11y.takeOne(model.name)}
            onPress={onTaken}
          />
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  top: { alignItems: 'flex-start' },
  wrap: { flexWrap: 'wrap' },
  flex: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  end: { alignItems: 'flex-end' },
  bar: { position: 'absolute', left: 0, top: 0, bottom: 0 },
});

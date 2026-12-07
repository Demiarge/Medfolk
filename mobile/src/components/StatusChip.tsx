import { StyleSheet, View } from 'react-native';

import { icons, useAppTheme, type IconName } from '@/theme';

import { AppIcon } from './AppIcon';
import { AppText } from './AppText';

export type ChipKind = 'taken' | 'due' | 'missed' | 'info' | 'skipped';

type StatusChipProps = { kind: ChipKind; label: string; icon?: IconName };

const DEFAULT_ICON: Record<ChipKind, IconName> = {
  taken: icons.taken,
  due: icons.due,
  missed: icons.missed,
  info: icons.asNeeded,
  skipped: icons.skipped,
};

export function StatusChip({ kind, label, icon }: StatusChipProps) {
  const theme = useAppTheme();
  const c = theme.colors;
  const [bg, fg] = {
    taken: [c.successContainer, c.onSuccessContainer],
    due: [c.warningContainer, c.onWarningContainer],
    missed: [c.errorContainer, c.onErrorContainer],
    info: [c.infoContainer, c.onInfoContainer],
    skipped: [c.surfacePressed, c.onSurfaceVariant],
  }[kind];
  return (
    <View
      style={[
        styles.chip,
        {
          backgroundColor: bg,
          borderRadius: theme.radius.sm,
          minHeight: theme.sizes.statusChip,
          paddingHorizontal: theme.spacing.sm,
          gap: theme.spacing.xs,
        },
      ]}>
      <AppIcon name={icon ?? DEFAULT_ICON[kind]} size={theme.sizes.iconInChip} color={fg} />
      <AppText variant="label-sm" style={{ color: fg }}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start' },
});

import { StyleSheet, View } from 'react-native';

import { useAppTheme, type IconName } from '@/theme';

import { AppIcon } from './AppIcon';
import { AppText } from './AppText';

type SectionHeaderProps = {
  icon: IconName;
  title: string;
  time?: string;
  progress?: string;
};

export function SectionHeader({ icon, title, time, progress }: SectionHeaderProps) {
  const theme = useAppTheme();
  return (
    <View
      accessibilityRole="header"
      style={{ marginTop: theme.spacing.lg, marginBottom: theme.spacing.md }}>
      <View style={[styles.row, { gap: theme.spacing.sm }]}>
        <AppIcon name={icon} />
        <AppText variant="headline-lg" style={styles.title}>
          {title}
        </AppText>
        {time ? (
          <AppText variant="body-md" tone="variant">
            {time}
          </AppText>
        ) : null}
      </View>
      {progress ? (
        <AppText
          variant="body-sm"
          tone="variant"
          style={{ marginLeft: theme.sizes.icon + theme.spacing.sm }}>
          {progress}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1 },
});

import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import type { DoseUnit } from '@/domain/constants';
import { formatAmount, parseAmount, stepAmount } from '@/domain/dose';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

import { AppText } from './AppText';
import { IconButton } from './IconButton';

type StepperProps = {
  label: string;
  value: number;
  unit: DoseUnit;
  onChange: (value: number) => void;
};

/** Vertical stepper so three fit side by side on a 360-wide phone. The number is typeable. */
export function Stepper({ label, value, unit, onChange }: StepperProps) {
  const theme = useAppTheme();
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft == null) return;
    const parsed = parseAmount(draft);
    if (parsed != null) onChange(parsed);
    setDraft(null);
  };

  return (
    <View style={[styles.column, { gap: theme.spacing.xs }]}>
      <AppText variant="label-md" style={styles.center}>
        {label}
      </AppText>
      <IconButton
        icon={icons.add}
        accessibilityLabel={strings.a11y.increase(label)}
        onPress={() => onChange(stepAmount(value, 1, unit))}
      />
      <TextInput
        value={draft ?? formatAmount(value)}
        onFocus={() => setDraft(formatAmount(value))}
        onChangeText={setDraft}
        onBlur={commit}
        onSubmitEditing={commit}
        keyboardType="decimal-pad"
        selectTextOnFocus
        accessibilityLabel={label}
        style={[
          theme.typography['number-lg'],
          styles.center,
          {
            color: theme.colors.onSurface,
            minWidth: theme.sizes.touchTarget,
            minHeight: theme.sizes.touchTarget,
            borderRadius: theme.radius.sm,
            backgroundColor: theme.colors.surfaceVariant,
            paddingHorizontal: theme.spacing.sm,
          },
        ]}
      />
      <IconButton
        icon={icons.minus}
        accessibilityLabel={strings.a11y.decrease(label)}
        onPress={() => onChange(stepAmount(value, -1, unit))}
        disabled={value <= 0}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  column: { flex: 1, alignItems: 'center' },
  center: { textAlign: 'center' },
});

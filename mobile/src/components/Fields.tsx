import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Switch } from 'react-native-paper';

import { localDateToDate, minuteOfDay, toLocalDate, type LocalDate } from '@/domain/dates';
import { formatShortDate, useFormatters } from '@/format';
import { icons, useAppTheme, type IconName } from '@/theme';

import { AppIcon } from './AppIcon';
import { AppText } from './AppText';

type FieldButtonProps = {
  label: string;
  value: string;
  icon: IconName;
  onPress: () => void;
};

/** Looks like an outlined field; tapping opens a picker. */
export function FieldButton({ label, value, icon, onPress }: FieldButtonProps) {
  const theme = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}`}
      android_ripple={{ color: theme.colors.ripple }}
      style={[
        styles.field,
        {
          minHeight: theme.sizes.mainAction,
          borderRadius: theme.radius.md,
          borderWidth: theme.sizes.stroke,
          borderColor: theme.colors.outline,
          paddingHorizontal: theme.spacing.base,
          paddingVertical: theme.spacing.sm,
          gap: theme.spacing.md,
        },
      ]}>
      <AppIcon name={icon} color={theme.colors.onSurfaceVariant} />
      <View style={styles.flex}>
        <AppText variant="body-sm" tone="variant">
          {label}
        </AppText>
        <AppText variant="body-lg">{value}</AppText>
      </View>
    </Pressable>
  );
}

type DateFieldProps = { label: string; value: LocalDate; onChange: (date: LocalDate) => void };

export function DateField({ label, value, onChange }: DateFieldProps) {
  const open = () =>
    DateTimePickerAndroid.open({
      value: localDateToDate(value),
      mode: 'date',
      onValueChange: (_event, date) => onChange(toLocalDate(date)),
    });
  return (
    <FieldButton label={label} value={formatShortDate(value)} icon={icons.date} onPress={open} />
  );
}

/** Opens the date picker on its own, for buttons like "Pick a date". */
export function pickDate(initial: LocalDate, onPick: (date: LocalDate) => void) {
  DateTimePickerAndroid.open({
    value: localDateToDate(initial),
    mode: 'date',
    onValueChange: (_event, date) => onPick(toLocalDate(date)),
  });
}

type TimeFieldProps = { label: string; minute: number; onChange: (minute: number) => void };

export function TimeField({ label, minute, onChange }: TimeFieldProps) {
  const f = useFormatters();
  const open = () =>
    DateTimePickerAndroid.open({
      value: new Date(2000, 0, 1, 0, minute),
      mode: 'time',
      is24Hour: f.h24,
      onValueChange: (_event, date) => onChange(minuteOfDay(date)),
    });
  return <FieldButton label={label} value={f.time(minute)} icon={icons.time} onPress={open} />;
}

/** Opens the native time picker directly (no field), e.g. for "Add a time". */
export function pickTime(initialMinute: number, h24: boolean, onPick: (minute: number) => void) {
  DateTimePickerAndroid.open({
    value: new Date(2000, 0, 1, 0, initialMinute),
    mode: 'time',
    is24Hour: h24,
    onValueChange: (_event, date) => onPick(minuteOfDay(date)),
  });
}

type SwitchRowProps = {
  title: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  icon?: IconName;
};

export function SwitchRow({ title, subtitle, value, onValueChange, icon }: SwitchRowProps) {
  const theme = useAppTheme();
  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={title}
      android_ripple={{ color: theme.colors.ripple }}
      style={[
        styles.row,
        {
          minHeight: subtitle ? theme.sizes.listRowWithSubtitle : theme.sizes.listRow,
          paddingVertical: theme.spacing.sm,
          gap: theme.spacing.base,
        },
      ]}>
      {icon ? <AppIcon name={icon} color={theme.colors.onSurfaceVariant} /> : null}
      <View style={styles.flex}>
        <AppText variant="body-lg">{title}</AppText>
        {subtitle ? (
          <AppText variant="body-sm" tone="variant">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        color={theme.colors.primary}
        importantForAccessibility="no"
      />
    </Pressable>
  );
}

/** Section title inside forms and detail screens (label-md, secondary color). */
export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  const theme = useAppTheme();
  return (
    <View style={{ gap: theme.spacing.sm, marginTop: theme.spacing.lg }}>
      <AppText variant="label-md" tone="variant" accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { flexDirection: 'row', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
});

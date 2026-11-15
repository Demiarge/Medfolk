import { StyleSheet, View, type KeyboardTypeOptions } from 'react-native';
import { TextInput } from 'react-native-paper';

import { icons, useAppTheme } from '@/theme';

import { AppIcon } from './AppIcon';
import { AppText } from './AppText';

type TextFieldProps = {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  helper?: string;
  error?: string | null;
  keyboardType?: KeyboardTypeOptions;
  multiline?: boolean;
  autoFocus?: boolean;
  /** Text shown inside the field before the value, e.g. a currency sign. */
  prefix?: string;
  suffix?: string;
  onBlur?: () => void;
  secureTextEntry?: boolean;
  maxLength?: number;
  onSubmitEditing?: () => void;
};

export function TextField({
  label,
  value,
  onChangeText,
  placeholder,
  helper,
  error,
  keyboardType,
  multiline,
  autoFocus,
  prefix,
  suffix,
  onBlur,
  secureTextEntry,
  maxLength,
  onSubmitEditing,
}: TextFieldProps) {
  const theme = useAppTheme();
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <TextInput
        mode="outlined"
        label={label}
        value={value}
        onChangeText={onChangeText}
        onBlur={onBlur}
        secureTextEntry={secureTextEntry}
        maxLength={maxLength}
        onSubmitEditing={onSubmitEditing}
        placeholder={placeholder}
        keyboardType={keyboardType}
        multiline={multiline}
        autoFocus={autoFocus}
        error={!!error}
        maxFontSizeMultiplier={0}
        outlineColor={theme.colors.outline}
        activeOutlineColor={theme.colors.primary}
        textColor={theme.colors.onSurface}
        outlineStyle={{ borderRadius: theme.radius.md }}
        style={[
          theme.typography['body-lg'],
          { backgroundColor: theme.colors.background, minHeight: theme.sizes.mainAction },
        ]}
        left={prefix ? <TextInput.Affix text={prefix} /> : undefined}
        right={suffix ? <TextInput.Affix text={suffix} /> : undefined}
      />
      {error ? (
        <View style={[styles.row, { gap: theme.spacing.xs }]}>
          <AppIcon name={icons.missed} size={theme.sizes.iconInChip} color={theme.colors.error} />
          <AppText variant="body-sm" tone="error" style={styles.flex}>
            {error}
          </AppText>
        </View>
      ) : helper ? (
        <AppText variant="body-sm" tone="variant">
          {helper}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
});

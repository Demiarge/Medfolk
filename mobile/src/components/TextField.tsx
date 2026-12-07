import { useEffect, useRef } from 'react';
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
  /**
   * Focus (and open the keyboard) after this many ms. autoFocus does nothing in a Modal
   * that is still animating in, e.g. the lock screen.
   */
  focusAfterMs?: number;
  /** For addresses and codes: no capitals or autocorrect. */
  plain?: boolean;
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
  focusAfterMs,
  plain,
}: TextFieldProps) {
  const theme = useAppTheme();
  const input = useRef<{ focus(): void } | null>(null);
  useEffect(() => {
    if (focusAfterMs == null) return;
    const timer = setTimeout(() => input.current?.focus(), focusAfterMs);
    return () => clearTimeout(timer);
  }, [focusAfterMs]);
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <TextInput
        // Paper's ref type is a union of two instance types; only focus() is used.
        ref={input as never}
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
        autoCapitalize={plain ? 'none' : undefined}
        autoCorrect={plain ? false : undefined}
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

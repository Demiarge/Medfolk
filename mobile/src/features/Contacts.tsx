import * as Clipboard from 'expo-clipboard';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { ChipRow, FilterChip } from '@/components/Chips';
import { IconButton } from '@/components/IconButton';
import { Sheet } from '@/components/Sheet';
import { TextField } from '@/components/TextField';
import { CONTACT_KINDS, type ContactKind } from '@/domain/constants';
import { callSheetOrder, contactUrl, type ContactDraft } from '@/domain/contacts';
import type { Clinic, Contact, Doctor } from '@/db/repos/care';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { icons, useAppTheme, type IconName } from '@/theme';

export const CONTACT_ICONS: Record<ContactKind, IconName> = {
  phone: icons.call,
  whatsapp: icons.whatsapp,
  email: icons.email,
  website: icons.website,
  other: icons.otherContact,
};

const KEYBOARD: Record<ContactKind, 'phone-pad' | 'email-address' | 'url' | 'default'> = {
  phone: 'phone-pad',
  whatsapp: 'phone-pad',
  email: 'email-address',
  website: 'url',
  other: 'default',
};

export function draftsFrom(list: readonly Contact[]): ContactDraft[] {
  return list.map((c) => ({ id: c.id, kind: c.kind, label: c.label ?? '', value: c.value }));
}

/** Repeatable rows: kind, label ("Serial booking") and the number or address. */
export function ContactsEditor({
  value,
  onChange,
}: {
  value: ContactDraft[];
  onChange: (next: ContactDraft[]) => void;
}) {
  const theme = useAppTheme();
  const set = (i: number, patch: Partial<ContactDraft>) =>
    onChange(value.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  return (
    <View style={{ gap: theme.spacing.lg }}>
      {value.map((d, i) => (
        <View
          key={d.id ?? `new-${i}`}
          style={{
            gap: theme.spacing.sm,
            padding: theme.spacing.md,
            borderRadius: theme.radius.md,
            borderWidth: theme.sizes.stroke,
            borderColor: theme.colors.outlineVariant,
          }}>
          <View style={[styles.row, { gap: theme.spacing.sm }]}>
            <View style={styles.flex}>
              <ChipRow>
                {CONTACT_KINDS.map((k) => (
                  <FilterChip
                    key={k}
                    label={strings.contacts.kinds[k]}
                    icon={CONTACT_ICONS[k]}
                    selected={d.kind === k}
                    onPress={() => set(i, { kind: k })}
                  />
                ))}
              </ChipRow>
            </View>
            <IconButton
              icon={icons.remove}
              accessibilityLabel={strings.contacts.remove}
              onPress={() => onChange(value.filter((_, j) => j !== i))}
            />
          </View>
          <TextField
            label={strings.contacts.label}
            placeholder={strings.contacts.labelPlaceholder}
            value={d.label}
            onChangeText={(label) => set(i, { label })}
          />
          <TextField
            label={strings.contacts.value}
            value={d.value}
            onChangeText={(v) => set(i, { value: v })}
            keyboardType={KEYBOARD[d.kind]}
          />
        </View>
      ))}
      <AppButton
        variant="secondary"
        icon={icons.add}
        label={strings.contacts.add}
        onPress={() => onChange([...value, { kind: 'phone', label: '', value: '' }])}
        fullWidth
      />
    </View>
  );
}

async function openContact(kind: ContactKind, value: string) {
  const url = contactUrl(kind, value);
  if (!url) {
    await Clipboard.setStringAsync(value);
    showSnackbar(strings.contacts.copied);
    return;
  }
  try {
    await Linking.openURL(url);
  } catch {
    showSnackbar(strings.contacts.cantOpen);
  }
}

/**
 * "Call": the clinic's numbers first ("Medinova · Serial booking"), then the doctor's own.
 * Tap opens the dialer, WhatsApp, mail or browser; touch and hold copies.
 */
export function CallSheet({
  visible,
  onDismiss,
  title,
  doctor,
  clinic,
  contacts,
}: {
  visible: boolean;
  onDismiss: () => void;
  title: string;
  doctor: Doctor | null | undefined;
  clinic: Clinic | null | undefined;
  contacts: readonly Contact[];
}) {
  const theme = useAppTheme();
  const rows = callSheetOrder(
    contacts.filter((c) => clinic && c.ownerId === clinic.id),
    contacts.filter((c) => doctor && c.ownerId === doctor.id),
  );
  return (
    <Sheet visible={visible} onDismiss={onDismiss} title={title}>
      {rows.length === 0 ? (
        <AppText variant="body-lg" tone="variant">
          {strings.contacts.none}
        </AppText>
      ) : (
        <View style={{ gap: theme.spacing.xs }}>
          {rows.map((c) => {
            const line =
              c.ownerType === 'clinic'
                ? strings.contacts.clinicLabel(clinic?.name ?? '', c.label)
                : strings.contacts.doctorLabel(doctor?.name ?? '', c.label);
            return (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                accessibilityLabel={`${strings.contacts.kinds[c.kind]}, ${line}, ${c.value}`}
                accessibilityHint={strings.contacts.copyHint}
                android_ripple={{ color: theme.colors.ripple }}
                onPress={() => {
                  onDismiss();
                  void openContact(c.kind, c.value);
                }}
                onLongPress={() => {
                  // The snackbar lives under the sheet, so close it to show "Copied".
                  onDismiss();
                  void Clipboard.setStringAsync(c.value).then(() =>
                    showSnackbar(strings.contacts.copied),
                  );
                }}
                style={[
                  styles.row,
                  {
                    gap: theme.spacing.md,
                    minHeight: theme.sizes.listRowWithSubtitle,
                    paddingVertical: theme.spacing.sm,
                  },
                ]}>
                <AppIcon name={CONTACT_ICONS[c.kind]} color={theme.colors.primary} />
                <View style={styles.flex}>
                  <AppText variant="label-lg">{line}</AppText>
                  <AppText variant="body-md" tone="variant">
                    {`${strings.contacts.kinds[c.kind]} · ${c.value}`}
                  </AppText>
                </View>
              </Pressable>
            );
          })}
          <AppText variant="body-sm" tone="variant">
            {strings.contacts.copyHint}
          </AppText>
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
});

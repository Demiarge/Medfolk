import { useEffect, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppButton } from '@/components/AppButton';
import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { ChipRow, FilterChip } from '@/components/Chips';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { SwitchRow } from '@/components/Fields';
import { GroupTitle, ListRow } from '@/components/ListRow';
import { Sheet } from '@/components/Sheet';
import { TextField } from '@/components/TextField';
import { useProfiles } from '@/db/queries';
import { useSettingsStore } from '@/state/settings-store';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

import {
  biometricsAvailable,
  clearPin,
  setPin,
  unlockWithBiometrics,
  unlockWithPin,
  useLockStore,
} from './app-lock';
import { refreshWidget } from './widget';

const PIN_MIN = 4;
const PIN_MAX = 8;
const digitsOnly = (t: string) => t.replace(/\D/g, '').slice(0, PIN_MAX);

/** Covers the whole app while locked. A Modal so it also sits above open sheets. */
export function LockGate() {
  const locked = useLockStore((s) => s.locked);
  return (
    <Modal
      visible={locked}
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => {}}>
      {locked ? <LockContent /> : null}
    </Modal>
  );
}

// Mounted only while locked, so the typed PIN and messages start fresh every time.
function LockContent() {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const biometric = useSettingsStore((s) => s.settings.appLockBiometric);
  const [pin, setPinText] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (biometric) void unlockWithBiometrics();
  }, [biometric]);

  const submit = () => {
    if (busy || pin.length < PIN_MIN) return;
    setBusy(true);
    unlockWithPin(pin)
      .then((r) => {
        setPinText('');
        if (r === 'wrong') setMessage(strings.lock.wrong);
        if (r === 'wait') {
          const s = Math.ceil((useLockStore.getState().waitUntil - Date.now()) / 1000);
          setMessage(strings.lock.wait(Math.max(1, s)));
        }
      })
      .finally(() => setBusy(false));
  };

  return (
    <View
      style={[
        styles.page,
        {
          backgroundColor: theme.colors.background,
          paddingTop: insets.top + theme.spacing.xxl,
          paddingBottom: insets.bottom + theme.spacing.lg,
          paddingHorizontal: theme.spacing.base,
          gap: theme.spacing.lg,
        },
      ]}>
      <View style={{ alignItems: 'center', gap: theme.spacing.md }}>
        <AppIcon name={icons.lock} size={theme.sizes.iconEmptyState} />
        <AppText variant="headline-lg" accessibilityRole="header">
          {strings.lock.unlockTitle}
        </AppText>
      </View>
      <TextField
        label={strings.lock.enterPin}
        value={pin}
        onChangeText={(t) => setPinText(digitsOnly(t))}
        keyboardType="number-pad"
        secureTextEntry
        maxLength={PIN_MAX}
        onSubmitEditing={submit}
        autoFocus={!biometric}
        error={message}
      />
      <AppButton
        label={strings.lock.unlock}
        disabled={busy || pin.length < PIN_MIN}
        onPress={submit}
        fullWidth
      />
      {biometric ? (
        <AppButton
          variant="secondary"
          icon={icons.fingerprint}
          label={strings.lock.useFingerprint}
          onPress={() => void unlockWithBiometrics()}
          fullWidth
        />
      ) : null}
      <AppText variant="body-md" tone="variant">
        {strings.lock.forgotHint}
      </AppText>
    </View>
  );
}

function PinSheet({ onDone, onDismiss }: { onDone: () => void; onDismiss: () => void }) {
  const [first, setFirst] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const next = () => {
    if (value.length < PIN_MIN) {
      setError(strings.lock.tooShort);
      return;
    }
    if (first == null) {
      setFirst(value);
      setValue('');
      setError(null);
      return;
    }
    if (value !== first) {
      setFirst(null);
      setValue('');
      setError(strings.lock.mismatch);
      return;
    }
    setBusy(true);
    setPin(value)
      .then(onDone)
      .finally(() => setBusy(false));
  };

  return (
    <Sheet
      visible
      onDismiss={onDismiss}
      title={first == null ? strings.lock.setTitle : strings.lock.confirmTitle}
      footer={
        <AppButton
          label={first == null ? strings.lock.next : strings.common.save}
          disabled={busy}
          onPress={next}
          fullWidth
        />
      }>
      <AppText variant="body-lg" tone="variant">
        {strings.lock.setHint}
      </AppText>
      <TextField
        key={first == null ? 'first' : 'confirm'}
        label={strings.lock.pin}
        value={value}
        onChangeText={(t) => setValue(digitsOnly(t))}
        keyboardType="number-pad"
        secureTextEntry
        maxLength={PIN_MAX}
        onSubmitEditing={next}
        autoFocus
        error={error}
      />
    </Sheet>
  );
}

export function AppLockSettings() {
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  const [choosing, setChoosing] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);

  return (
    <>
      <GroupTitle>{strings.lock.group}</GroupTitle>
      <SwitchRow
        icon={icons.lock}
        title={strings.lock.toggle}
        subtitle={strings.lock.toggleHint}
        value={settings.appLock}
        onValueChange={(on) => (on ? setChoosing(true) : setConfirmOff(true))}
      />
      {settings.appLock ? (
        <>
          <SwitchRow
            icon={icons.fingerprint}
            title={strings.lock.fingerprint}
            subtitle={strings.lock.fingerprintHint}
            value={settings.appLockBiometric}
            onValueChange={(on) => {
              if (!on) {
                void update('appLockBiometric', false);
                return;
              }
              void biometricsAvailable().then((ok) => {
                if (ok) void update('appLockBiometric', true);
                else showSnackbar(strings.lock.noBiometrics);
              });
            }}
          />
          <ListRow
            icon={icons.edit}
            title={strings.lock.changePin}
            onPress={() => setChoosing(true)}
          />
        </>
      ) : null}
      {choosing ? (
        <PinSheet
          onDismiss={() => setChoosing(false)}
          onDone={() => {
            setChoosing(false);
            if (!settings.appLock) {
              void update('appLock', true);
              showSnackbar(strings.lock.on);
            } else {
              showSnackbar(strings.care.saved);
            }
          }}
        />
      ) : null}
      <ConfirmDialog
        visible={confirmOff}
        title={strings.lock.turnOffTitle}
        body={strings.lock.turnOffBody}
        confirmLabel={strings.lock.turnOff}
        destructive
        onDismiss={() => setConfirmOff(false)}
        onConfirm={() => {
          setConfirmOff(false);
          void clearPin().then(async () => {
            await update('appLockBiometric', false);
            await update('appLock', false);
            showSnackbar(strings.lock.off);
          });
        }}
      />
    </>
  );
}

export function WidgetSettings() {
  const theme = useAppTheme();
  const profiles = useProfiles();
  const chosen = useSettingsStore((s) => s.settings.widgetProfile);
  const update = useSettingsStore((s) => s.update);
  const pick = (value: string) => {
    void update('widgetProfile', value).then(() => refreshWidget());
  };
  const current = profiles.some((p) => p.id === chosen) ? chosen : 'all';
  return (
    <>
      <GroupTitle>{strings.widget.group}</GroupTitle>
      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="body-md" tone="variant">
          {strings.widget.profile}
        </AppText>
        <ChipRow>
          <FilterChip
            label={strings.profiles.all}
            selected={current === 'all'}
            onPress={() => pick('all')}
          />
          {profiles.map((p) => (
            <FilterChip
              key={p.id}
              label={p.name}
              dotColor={theme.colors.profile[p.color]}
              selected={current === p.id}
              onPress={() => pick(p.id)}
            />
          ))}
        </ChipRow>
        <AppText variant="body-md" tone="variant">
          {strings.widget.hint}
        </AppText>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
});

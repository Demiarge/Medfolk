import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { AppButton } from '@/components/AppButton';
import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { Screen } from '@/components/Screen';
import { useSyncStore } from '@/state/sync-store';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { PairChoiceSummary, PairProfileChooser } from '@/features/Sharing';
import { startHosting, stopHosting } from '@/sync/wifi';
import { icons, QR_TILE, useAppTheme } from '@/theme';

const spacedCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

export default function PairScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const hosting = useSyncStore((s) => s.hosting);
  const lastPaired = useSyncStore((s) => s.lastPaired);
  const [state, setState] = useState<'starting' | 'ready' | 'noWifi'>('starting');
  const [openedAt] = useState(() => Date.now());
  // Profiles are chosen first; the code only appears after that.
  const [chosen, setChosen] = useState(false);

  useEffect(() => {
    useSyncStore.setState({ pairShare: [] });
  }, []);

  useEffect(() => {
    if (!chosen) return;
    let alive = true;
    void startHosting().then((ok) => alive && setState(ok ? 'ready' : 'noWifi'));
    return () => {
      alive = false;
      stopHosting();
    };
  }, [chosen]);

  useEffect(() => {
    if (lastPaired && lastPaired.at > openedAt) {
      showSnackbar(strings.sync.paired(lastPaired.name));
      router.back();
    }
  }, [lastPaired, router, openedAt]);

  return (
    <Screen title={strings.sync.pairTitle} back padBottomInset>
      {!chosen ? (
        <PairProfileChooser onNext={() => setChosen(true)} />
      ) : (
        <View style={{ gap: theme.spacing.lg, alignItems: 'center' }}>
          <View style={styles.full}>
            <PairChoiceSummary
              onChange={() => {
                setChosen(false);
                setState('starting');
              }}
            />
          </View>
          <AppText variant="body-lg" style={styles.full}>
            {strings.sync.pairShowIntro}
          </AppText>

          {state === 'starting' ? (
            <AppText variant="body-lg" tone="variant">
              {strings.sync.starting}
            </AppText>
          ) : null}

          {state === 'noWifi' ? (
            <View style={[styles.row, { gap: theme.spacing.sm }]}>
              <AppIcon name={icons.missed} color={theme.colors.error} />
              <AppText variant="body-lg" tone="error" style={styles.shrink}>
                {strings.sync.noWifi}
              </AppText>
            </View>
          ) : null}

          {state === 'ready' && hosting?.qr ? (
            <View
              accessible
              accessibilityLabel={strings.sync.pairTitle}
              style={{
                backgroundColor: QR_TILE.background,
                padding: theme.spacing.base,
                borderRadius: theme.radius.lg,
              }}>
              <QRCode
                value={hosting.qr}
                size={theme.sizes.qrCode}
                color={QR_TILE.foreground}
                backgroundColor={QR_TILE.background}
                ecl="M"
              />
            </View>
          ) : null}

          {state === 'ready' && hosting ? (
            <View style={{ alignItems: 'center', gap: theme.spacing.xs }}>
              <AppText variant="label-md" tone="variant">
                {strings.sync.pairCodeLabel}
              </AppText>
              <AppText
                variant="headline-display"
                accessibilityLabel={hosting.code.split('').join(' ')}
                selectable>
                {spacedCode(hosting.code)}
              </AppText>
              {hosting.note === 'codeChanged' ? (
                <View style={[styles.row, { gap: theme.spacing.sm }]}>
                  <AppIcon name={icons.due} color={theme.colors.warning} />
                  <AppText variant="body-md" style={styles.shrink}>
                    {strings.sync.codeChanged}
                  </AppText>
                </View>
              ) : null}
            </View>
          ) : null}

          <AppButton
            variant="secondary"
            icon={icons.qrScan}
            label={strings.sync.scanInstead}
            onPress={() => router.replace('/pair-scan')}
            fullWidth
          />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  full: { alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  shrink: { flexShrink: 1 },
});

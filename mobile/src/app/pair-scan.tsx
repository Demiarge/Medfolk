import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { PairChoiceSummary, PairProfileChooser } from '@/features/Sharing';
import { pairWithCode, pairWithQr, type PairResult } from '@/sync/wifi';
import { icons, useAppTheme } from '@/theme';

type Status = { kind: 'idle' } | { kind: 'busy' } | { kind: 'error'; message: string };

export default function PairScanScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [typing, setTyping] = useState(false);
  const [code, setCode] = useState('');
  const [chosen, setChosen] = useState(false);
  const busy = useRef(false);
  // The camera reports the same code many times a second; don't retry a failed one at once.
  const lastScan = useRef({ data: '', at: 0 });

  const finish = (result: PairResult) => {
    busy.current = false;
    if (result.ok) {
      showSnackbar(strings.sync.paired(result.name));
      router.back();
    } else {
      setStatus({ kind: 'error', message: result.message });
    }
  };

  const run = (task: () => Promise<PairResult>) => {
    if (busy.current) return;
    busy.current = true;
    setStatus({ kind: 'busy' });
    task().then(finish, () => finish({ ok: false, message: strings.sync.pairFailed }));
  };

  const digits = code.replace(/\D/g, '');

  return (
    <Screen title={strings.sync.scanTitle} back padBottomInset>
      {!chosen ? (
        <PairProfileChooser onNext={() => setChosen(true)} />
      ) : (
        <View style={{ gap: theme.spacing.lg }}>
          <PairChoiceSummary onChange={() => setChosen(false)} />
          {!typing ? (
            permission?.granted ? (
              <>
                <AppText variant="body-lg">{strings.sync.scanHint}</AppText>
                <View
                  style={[
                    styles.camera,
                    { borderRadius: theme.radius.lg, backgroundColor: theme.colors.surfaceVariant },
                  ]}>
                  <CameraView
                    style={StyleSheet.absoluteFill}
                    facing="back"
                    barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                    onBarcodeScanned={
                      status.kind === 'busy'
                        ? undefined
                        : ({ data }) => {
                            const now = Date.now();
                            if (
                              data === lastScan.current.data &&
                              now - lastScan.current.at < 4000
                            ) {
                              return;
                            }
                            lastScan.current = { data, at: now };
                            run(() => pairWithQr(data));
                          }
                    }
                  />
                </View>
              </>
            ) : (
              <>
                <AppText variant="body-lg">{strings.sync.cameraNeeded}</AppText>
                <AppButton
                  icon={icons.camera}
                  label={strings.sync.allowCamera}
                  onPress={() => void requestPermission()}
                  fullWidth
                />
              </>
            )
          ) : (
            <>
              <TextField
                label={strings.sync.codeField}
                value={code}
                onChangeText={(t) => setCode(t.replace(/[^\d ]/g, '').slice(0, 7))}
                keyboardType="number-pad"
                autoFocus
              />
              <AppButton
                label={status.kind === 'busy' ? strings.sync.connecting : strings.sync.connect}
                disabled={digits.length !== 6 || status.kind === 'busy'}
                onPress={() => run(() => pairWithCode(digits))}
                fullWidth
              />
            </>
          )}

          {status.kind === 'busy' ? (
            <View style={[styles.row, { gap: theme.spacing.sm }]}>
              <AppIcon name={icons.sync} color={theme.colors.primary} />
              <AppText variant="body-lg" style={styles.shrink}>
                {strings.sync.waitingOther}
              </AppText>
            </View>
          ) : null}
          {status.kind === 'error' ? (
            <View style={[styles.row, { gap: theme.spacing.sm }]} accessibilityLiveRegion="polite">
              <AppIcon name={icons.missed} color={theme.colors.error} />
              <AppText variant="body-lg" tone="error" style={styles.shrink}>
                {status.message}
              </AppText>
            </View>
          ) : null}

          <AppButton
            variant="secondary"
            icon={typing ? icons.qrScan : icons.edit}
            label={typing ? strings.sync.scanTitle : strings.sync.typeCode}
            onPress={() => {
              setTyping(!typing);
              setStatus({ kind: 'idle' });
            }}
            fullWidth
          />
          <AppButton
            variant="text"
            icon={icons.qr}
            label={strings.sync.showInstead}
            onPress={() => router.replace('/pair')}
            fullWidth
          />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  camera: { width: '100%', aspectRatio: 1, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center' },
  shrink: { flexShrink: 1 },
});

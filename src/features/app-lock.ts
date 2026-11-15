import { getRandomBytes } from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { useSettingsStore } from '@/state/settings-store';
import { strings } from '@/strings';
import { Net } from '@/sync/net';

const PIN_KEY = 'lock.pin';
const ITERATIONS = 120_000;
const AWAY_MS = 5 * 60 * 1000;
const FREE_TRIES = 5;
const WAIT_MS = 30_000;

type StoredPin = { salt: string; hash: string; iterations: number };

type LockState = { locked: boolean; waitUntil: number };

export const useLockStore = create<LockState>(() => ({ locked: false, waitUntil: 0 }));

let wrongTries = 0;
let backgroundAt: number | null = null;
let watching = false;

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function setPin(pin: string): Promise<void> {
  const salt = toHex(getRandomBytes(16));
  const hash = await Net.pbkdf2(pin, salt, ITERATIONS);
  const stored: StoredPin = { salt, hash, iterations: ITERATIONS };
  await SecureStore.setItemAsync(PIN_KEY, JSON.stringify(stored));
}

export async function clearPin(): Promise<void> {
  await SecureStore.deleteItemAsync(PIN_KEY);
}

async function readPin(): Promise<StoredPin | null> {
  const raw = await SecureStore.getItemAsync(PIN_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredPin;
  } catch {
    return null;
  }
}

export type UnlockResult = 'ok' | 'wrong' | 'wait';

export async function unlockWithPin(pin: string): Promise<UnlockResult> {
  if (Date.now() < useLockStore.getState().waitUntil) return 'wait';
  const stored = await readPin();
  // No PIN saved (e.g. secure store cleared): don't lock the person out of their own data.
  if (!stored) {
    useLockStore.setState({ locked: false });
    return 'ok';
  }
  const hash = await Net.pbkdf2(pin, stored.salt, stored.iterations);
  if (sameHex(hash, stored.hash)) {
    wrongTries = 0;
    useLockStore.setState({ locked: false, waitUntil: 0 });
    return 'ok';
  }
  wrongTries++;
  if (wrongTries >= FREE_TRIES) {
    useLockStore.setState({ waitUntil: Date.now() + WAIT_MS });
    wrongTries = 0;
    return 'wait';
  }
  return 'wrong';
}

export async function biometricsAvailable(): Promise<boolean> {
  try {
    return (
      (await LocalAuthentication.hasHardwareAsync()) &&
      (await LocalAuthentication.isEnrolledAsync())
    );
  } catch {
    return false;
  }
}

export async function unlockWithBiometrics(): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: strings.lock.biometricPrompt,
    cancelLabel: strings.common.cancel,
    disableDeviceFallback: true,
  });
  if (result.success) {
    wrongTries = 0;
    useLockStore.setState({ locked: false });
  }
  return result.success;
}

/** Locks now if the lock is on; then locks again after 5 minutes in the background. */
export function startAppLock() {
  if (useSettingsStore.getState().settings.appLock) useLockStore.setState({ locked: true });
  if (watching) return;
  watching = true;
  AppState.addEventListener('change', (state) => {
    if (!useSettingsStore.getState().settings.appLock) return;
    if (state === 'background') {
      backgroundAt = Date.now();
    } else if (state === 'active' && backgroundAt != null) {
      if (Date.now() - backgroundAt >= AWAY_MS) useLockStore.setState({ locked: true });
      backgroundAt = null;
    }
  });
}

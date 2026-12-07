import { eq, getTableColumns } from 'drizzle-orm';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { db } from '@/db/client';
import { ensureDeviceIdentity } from '@/db/device';
import {
  appSettings,
  profileDevicePrefs,
  SYNCED_TABLES,
  relayPeers,
  syncState,
  type SyncedTableName,
} from '@/db/schema';
import { loadSettings } from '@/db/settings';
import { isSettingKey } from '@/db/settings-model';
import { write } from '@/db/write';
import {
  backupFileName,
  backupPhotoFiles,
  buildBackup,
  parseBackup,
  type Backup,
  type BackupProblem,
} from '@/domain/backup';
import { todayLocal } from '@/domain/dates';
import { useSettingsStore } from '@/state/settings-store';
import { Net } from '@/sync/net';
import { afterRestore, type RelayPeerState } from '@/sync/relay';
import { SYNC_SCHEMA_VERSION } from '@/sync/types';

import { photosDirectory } from './photos';
import { refreshReminders } from './reminders';

const DATA_FILE = 'data.json';
// The lock belongs to this phone and its PIN; a backup must never switch it on elsewhere.
const PHONE_ONLY_SETTINGS = new Set(['appLock', 'appLockBiometric']);
const backedUpSetting = (key: string) => isSettingKey(key) && !PHONE_ONLY_SETTINGS.has(key);
const TABLE_NAMES = Object.keys(SYNCED_TABLES) as SyncedTableName[];

function freshDir(name: string): Directory {
  const dir = new Directory(Paths.cache, name);
  if (dir.exists) dir.delete();
  dir.create({ intermediates: true });
  return dir;
}

/** Packs everything into one zip and opens the share sheet. */
export async function exportBackup(): Promise<'shared' | 'unavailable'> {
  if (!(await Sharing.isAvailableAsync())) return 'unavailable';
  const me = await ensureDeviceIdentity();
  const tables = {} as Record<SyncedTableName, Record<string, unknown>[]>;
  for (const name of TABLE_NAMES) {
    tables[name] = db.select().from(SYNCED_TABLES[name]).all() as Record<string, unknown>[];
  }
  const backup = buildBackup({
    tables,
    settings: db.select().from(appSettings).all(),
    devicePrefs: db.select().from(profileDevicePrefs).all(),
    schema: SYNC_SCHEMA_VERSION,
    createdAt: Date.now(),
    deviceName: me.name,
    isSettingKey: backedUpSetting,
  });

  const staging = freshDir('backup-staging');
  const out = new Directory(Paths.cache, 'backup-out');
  try {
    new File(staging, DATA_FILE).writeSync(JSON.stringify(backup));
    const photoDir = new Directory(staging, 'photos');
    photoDir.create();
    for (const name of backupPhotoFiles(backup)) {
      const source = new File(photosDirectory(), name);
      if (source.exists) source.copySync(new File(photoDir, name));
    }
    if (out.exists) out.delete();
    out.create();
    const zip = new File(out, backupFileName(todayLocal()));
    await Net.zipDirectory(staging.uri, zip.uri);
    await Sharing.shareAsync(zip.uri, { mimeType: 'application/zip', UTI: 'public.zip-archive' });
    return 'shared';
  } finally {
    if (staging.exists) staging.delete();
  }
}

export type PickedBackup =
  | { ok: true; backup: Backup; dir: Directory; counts: { profiles: number; medicines: number } }
  | { ok: false; problem: BackupProblem | 'cancelled' };

/** Lets the user pick a backup and checks it. Nothing changes until restoreBackup. */
export async function pickBackup(): Promise<PickedBackup> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
    copyToCacheDirectory: true,
  });
  const asset = picked.canceled ? undefined : picked.assets[0];
  if (!asset) return { ok: false, problem: 'cancelled' };

  const dir = freshDir('restore-staging');
  try {
    await Net.unzip(asset.uri, dir.uri);
  } catch {
    return { ok: false, problem: 'notBackup' };
  } finally {
    const copy = new File(asset.uri);
    if (copy.exists) copy.delete();
  }
  const data = new File(dir, DATA_FILE);
  if (!data.exists) return { ok: false, problem: 'notBackup' };
  let json: unknown;
  try {
    json = JSON.parse(await data.text());
  } catch {
    return { ok: false, problem: 'damaged' };
  }
  const parsed = parseBackup(json, { schema: SYNC_SCHEMA_VERSION, tables: TABLE_NAMES });
  if (!parsed.ok) return parsed;
  const live = (rows: Record<string, unknown>[] | undefined) =>
    (rows ?? []).filter((r) => r.deletedAt == null).length;
  return {
    ok: true,
    backup: parsed.backup,
    dir,
    counts: {
      profiles: live(parsed.backup.tables.profiles),
      medicines: live(parsed.backup.tables.medicines),
    },
  };
}

/** Replaces all data and photos on this phone with the backup. */
export async function restoreBackup(picked: Extract<PickedBackup, { ok: true }>): Promise<void> {
  const { backup, dir } = picked;

  write((w) => {
    for (const name of TABLE_NAMES) {
      const table = SYNCED_TABLES[name];
      const columns = new Set(Object.keys(getTableColumns(table)));
      w.tx.delete(table).run();
      for (const row of backup.tables[name] ?? []) {
        const values: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row)) if (columns.has(k)) values[k] = v;
        values.localSeq = w.nextSeq();
        w.tx
          .insert(table)
          .values(values as never)
          .run();
      }
    }
    w.tx.delete(profileDevicePrefs).run();
    for (const prefs of backup.devicePrefs) {
      w.tx
        .insert(profileDevicePrefs)
        .values(prefs as never)
        .onConflictDoNothing()
        .run();
    }
    for (const s of backup.settings) {
      if (!backedUpSetting(s.key)) continue;
      w.tx
        .insert(appSettings)
        .values(s)
        .onConflictDoUpdate({ target: appSettings.key, set: { value: s.value } })
        .run();
    }
    // Peers' copies may hold rows the backup doesn't; pull everything again next sync.
    w.tx.delete(syncState).run();
    for (const row of w.tx.select().from(relayPeers).all()) {
      const state = afterRestore(JSON.parse(row.state) as RelayPeerState);
      w.tx
        .update(relayPeers)
        .set({ state: JSON.stringify(state) })
        .where(eq(relayPeers.peerId, row.peerId))
        .run();
    }
    let max = '';
    for (const name of TABLE_NAMES) {
      for (const r of backup.tables[name] ?? [])
        if ((r.updatedAt as string) > max) max = r.updatedAt as string;
    }
    if (max) w.observe(max);
  });

  const photos = photosDirectory();
  for (const entry of photos.list()) entry.delete();
  const restored = new Directory(dir, 'photos');
  if (restored.exists) {
    for (const name of backupPhotoFiles(backup)) {
      const file = new File(restored, name);
      if (file.exists) file.moveSync(new File(photos, name));
    }
  }
  dir.delete();

  useSettingsStore.getState().hydrate(await loadSettings());
  await refreshReminders();
}

export function discardPicked(picked: PickedBackup) {
  if (picked.ok && picked.dir.exists) picked.dir.delete();
}

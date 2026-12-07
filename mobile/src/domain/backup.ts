import type { SyncedTableName } from '@/db/schema';

export const BACKUP_FORMAT = 'medfolk-backup';
export const BACKUP_VERSION = 1;

type Row = Record<string, unknown>;

export type Backup = {
  format: typeof BACKUP_FORMAT;
  version: number;
  /** Sync schema the rows were written with. */
  schema: number;
  createdAt: number;
  deviceName: string;
  /** Every row, tombstones included, so a restore is exact. */
  tables: Partial<Record<SyncedTableName, Row[]>>;
  /** app_settings rows for user settings only (no device id or clock). */
  settings: { key: string; value: string }[];
  devicePrefs: Row[];
};

export function buildBackup(input: {
  tables: Record<SyncedTableName, Row[]>;
  settings: { key: string; value: string }[];
  devicePrefs: Row[];
  schema: number;
  createdAt: number;
  deviceName: string;
  isSettingKey: (key: string) => boolean;
}): Backup {
  const tables: Partial<Record<SyncedTableName, Row[]>> = {};
  for (const [name, rows] of Object.entries(input.tables) as [SyncedTableName, Row[]][]) {
    tables[name] = rows.map(({ localSeq: _local, ...rest }) => rest);
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    schema: input.schema,
    createdAt: input.createdAt,
    deviceName: input.deviceName,
    tables,
    settings: input.settings.filter((s) => input.isSettingKey(s.key)),
    devicePrefs: input.devicePrefs,
  };
}

export type BackupProblem = 'notBackup' | 'newer' | 'damaged';

const isObject = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);

function isRow(v: unknown): v is Row {
  return (
    isObject(v) &&
    typeof v.id === 'string' &&
    typeof v.updatedAt === 'string' &&
    typeof v.updatedBy === 'string'
  );
}

export function parseBackup(
  value: unknown,
  current: { schema: number; tables: readonly SyncedTableName[] },
): { ok: true; backup: Backup } | { ok: false; problem: BackupProblem } {
  if (!isObject(value) || value.format !== BACKUP_FORMAT)
    return { ok: false, problem: 'notBackup' };
  if (typeof value.version !== 'number' || typeof value.schema !== 'number') {
    return { ok: false, problem: 'damaged' };
  }
  if (value.version > BACKUP_VERSION || value.schema > current.schema) {
    return { ok: false, problem: 'newer' };
  }
  if (!isObject(value.tables) || !Array.isArray(value.settings)) {
    return { ok: false, problem: 'damaged' };
  }
  const tables: Partial<Record<SyncedTableName, Row[]>> = {};
  for (const [name, rows] of Object.entries(value.tables)) {
    if (!current.tables.includes(name as SyncedTableName)) continue;
    if (!Array.isArray(rows) || !rows.every(isRow)) return { ok: false, problem: 'damaged' };
    tables[name as SyncedTableName] = rows;
  }
  const settings = value.settings.filter(
    (s): s is { key: string; value: string } =>
      isObject(s) && typeof s.key === 'string' && typeof s.value === 'string',
  );
  const devicePrefs = Array.isArray(value.devicePrefs)
    ? value.devicePrefs.filter((p): p is Row => isObject(p) && typeof p.profileId === 'string')
    : [];
  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      version: value.version,
      schema: value.schema,
      createdAt: typeof value.createdAt === 'number' ? value.createdAt : 0,
      deviceName: typeof value.deviceName === 'string' ? value.deviceName : '',
      tables,
      settings,
      devicePrefs,
    },
  };
}

/**
 * File names referenced by live photo rows and by this phone's own profile pictures; only these
 * are packed and restored.
 */
export function backupPhotoFiles(
  backup: Pick<Backup, 'tables'> & { devicePrefs?: Row[] },
): string[] {
  const synced = (backup.tables.photos ?? [])
    .filter((p) => p.deletedAt == null && typeof p.fileName === 'string')
    .map((p) => p.fileName as string);
  const local = (backup.devicePrefs ?? [])
    .map((p) => p.localPhoto)
    .filter((name): name is string => typeof name === 'string');
  return [...synced, ...local].filter((name) => /^[\w.-]+$/.test(name));
}

export function backupFileName(localDate: string): string {
  return `medfolk-backup-${localDate}.zip`;
}

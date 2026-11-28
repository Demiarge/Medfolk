import { backupPhotoFiles, buildBackup, parseBackup, type Backup } from './backup';

const row = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  createdAt: 1,
  updatedAt: '001763712000000-00000',
  deletedAt: null,
  updatedBy: 'dev-a',
  localSeq: 7,
  ...extra,
});

const TABLES = ['profiles', 'medicines', 'photos'] as const;

function sample(): Backup {
  return buildBackup({
    tables: {
      profiles: [row('p1', { name: 'Father' }), row('p2', { name: 'Old', deletedAt: 5 })],
      medicines: [row('m1', { name: 'Napa' })],
      photos: [
        row('ph1', { fileName: 'ph1.jpg' }),
        row('ph2', { fileName: 'ph2.jpg', deletedAt: 9 }),
        row('ph3', { fileName: '../evil.jpg' }),
      ],
    } as never,
    settings: [
      { key: 'snoozeMinutes', value: '15' },
      { key: 'device.id', value: '"dev-a"' },
      { key: 'sync.hlc', value: '"x"' },
    ],
    devicePrefs: [{ profileId: 'p1', remindOnDevice: true }],
    schema: 1,
    createdAt: 1000,
    deviceName: 'My phone',
    isSettingKey: (k) => k === 'snoozeMinutes',
  });
}

describe('backup', () => {
  it('keeps tombstones, drops local_seq and device-only settings', () => {
    const b = sample();
    expect(b.tables.profiles).toHaveLength(2);
    expect(b.tables.profiles![0]).not.toHaveProperty('localSeq');
    expect(b.settings).toEqual([{ key: 'snoozeMinutes', value: '15' }]);
  });

  it('round-trips through JSON exactly', () => {
    const b = sample();
    const parsed = parseBackup(JSON.parse(JSON.stringify(b)), { schema: 1, tables: TABLES });
    expect(parsed).toEqual({ ok: true, backup: b });
  });

  it('rejects files that are not backups, are newer or are damaged', () => {
    const b = sample();
    const check = (v: unknown) => parseBackup(v, { schema: 1, tables: TABLES });
    expect(check({ hello: 1 })).toEqual({ ok: false, problem: 'notBackup' });
    expect(check(null)).toEqual({ ok: false, problem: 'notBackup' });
    expect(check({ ...b, schema: 2 })).toEqual({ ok: false, problem: 'newer' });
    expect(check({ ...b, version: 9 })).toEqual({ ok: false, problem: 'newer' });
    expect(check({ ...b, tables: { profiles: [{ id: 1 }] } })).toEqual({
      ok: false,
      problem: 'damaged',
    });
  });

  it('ignores tables this version does not know', () => {
    const b = { ...sample(), tables: { ...sample().tables, future_table: [row('x')] } };
    const parsed = parseBackup(b, { schema: 1, tables: TABLES });
    expect(parsed.ok && Object.keys(parsed.backup.tables)).toEqual([
      'profiles',
      'medicines',
      'photos',
    ]);
  });

  it('packs only live photos with safe file names', () => {
    expect(backupPhotoFiles(sample())).toEqual(['ph1.jpg']);
  });

  it("packs this phone's own profile pictures too", () => {
    const b = { ...sample(), devicePrefs: [{ profileId: 'p1', localPhoto: 'me.jpg' }] };
    expect(backupPhotoFiles(b)).toEqual(['ph1.jpg', 'me.jpg']);
  });

  it('round-trips the prescription tables and PDF files', () => {
    const tables = [
      'profiles',
      'clinics',
      'contacts',
      'prescriptions',
      'appointments',
      'photos',
    ] as const;
    const b = buildBackup({
      tables: {
        profiles: [row('p1', { name: 'Father' })],
        clinics: [row('c1', { profileId: 'p1', name: 'Medinova' })],
        contacts: [
          row('k1', {
            profileId: 'p1',
            ownerType: 'clinic',
            ownerId: 'c1',
            kind: 'phone',
            value: '10678',
          }),
        ],
        prescriptions: [row('rx1', { profileId: 'p1', title: 'Diabetes', status: 'active' })],
        appointments: [
          row('a1', {
            profileId: 'p1',
            kind: 'revisit',
            visitDate: '2026-12-07',
            visitMinute: null,
          }),
        ],
        photos: [
          row('f1', {
            profileId: 'p1',
            ownerType: 'prescription',
            ownerId: 'rx1',
            fileName: 'f1.pdf',
            mimeType: 'application/pdf',
            displayName: 'Lab report.pdf',
          }),
          row('f2', {
            profileId: 'p1',
            ownerType: 'prescription',
            ownerId: 'rx1',
            fileName: 'f2.jpg',
          }),
        ],
      } as never,
      settings: [],
      devicePrefs: [],
      schema: 2,
      createdAt: 1,
      deviceName: 'Phone',
      isSettingKey: () => true,
    });
    const parsed = parseBackup(JSON.parse(JSON.stringify(b)), { schema: 2, tables });
    expect(parsed).toEqual({ ok: true, backup: b });
    expect(backupPhotoFiles(b)).toEqual(['f1.pdf', 'f2.jpg']);
    // profile_shares is local-only: it isn't a synced table, so it can't be in a backup.
    expect(Object.keys(b.tables)).not.toContain('profile_shares');
  });
});

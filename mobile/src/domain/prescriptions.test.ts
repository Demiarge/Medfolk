import {
  checkPdf,
  formatBytes,
  MAX_PDF_BYTES,
  storedFileName,
  unsortedPrescriptionFiles,
} from './files';
import { groupByPrescription, planPrescriptionUpdate } from './prescriptions';

describe('update prescription', () => {
  const meds = [
    { id: 'keep', courseStartDate: '2026-11-01', courseDays: 30 },
    { id: 'stop', courseStartDate: '2026-11-01', courseDays: null },
    { id: 'change', courseStartDate: '2026-11-10', courseDays: 30 },
    { id: 'future', courseStartDate: '2026-12-01', courseDays: 10 },
    { id: 'over', courseStartDate: '2026-11-01', courseDays: 5 },
  ];

  it('moves kept and changed medicines and ends stopped ones today', () => {
    const ops = planPrescriptionUpdate(
      meds,
      { stop: 'stop', change: 'change', future: 'stop', over: 'stop' },
      'rx2',
      '2026-11-22',
    );
    expect(ops).toEqual([
      { kind: 'move', medicineId: 'keep', prescriptionId: 'rx2' },
      { kind: 'endToday', medicineId: 'stop', courseDays: 22 },
      { kind: 'move', medicineId: 'change', prescriptionId: 'rx2' },
      { kind: 'pause', medicineId: 'future' },
    ]);
  });
});

describe('prescription files', () => {
  it('accepts PDFs up to 20 MB and cleans the name', () => {
    expect(checkPdf('Report: Nov/2026.pdf', 1000, 'application/pdf')).toEqual({
      ok: true,
      displayName: 'Report Nov2026.pdf',
    });
    expect(checkPdf('scan.PDF', MAX_PDF_BYTES, null)).toEqual({
      ok: true,
      displayName: 'scan.PDF',
    });
    expect(checkPdf('big.pdf', MAX_PDF_BYTES + 1, 'application/pdf')).toEqual({
      ok: false,
      reason: 'tooBig',
    });
    expect(checkPdf('photo.jpg', 10, 'image/jpeg')).toEqual({ ok: false, reason: 'notPdf' });
    expect(checkPdf('', 10, 'application/pdf')).toEqual({
      ok: true,
      displayName: 'prescription.pdf',
    });
  });

  it('names stored files by type and shows sizes', () => {
    expect(storedFileName('abc', 'application/pdf')).toBe('abc.pdf');
    expect(storedFileName('abc', 'image/jpeg')).toBe('abc.jpg');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('finds old prescription files that belong to no prescription', () => {
    const files = [
      { id: 'a', ownerType: 'prescription', ownerId: 'profile1', deletedAt: null },
      { id: 'b', ownerType: 'prescription', ownerId: 'rx1', deletedAt: null },
      { id: 'c', ownerType: 'prescription', ownerId: 'doctor1', deletedAt: 3 },
      { id: 'd', ownerType: 'medicine', ownerId: 'm1', deletedAt: null },
    ];
    expect(unsortedPrescriptionFiles(files, new Set(['rx1'])).map((f) => f.id)).toEqual(['a']);
  });
});

describe('groupByPrescription', () => {
  it('lists medicines under their prescription, the rest last', () => {
    const meds = [
      { id: 'a', prescriptionId: 'p2' },
      { id: 'b', prescriptionId: null },
      { id: 'c', prescriptionId: 'p1' },
      { id: 'd', prescriptionId: 'gone' },
      { id: 'e', prescriptionId: 'p2' },
    ];
    const groups = groupByPrescription(meds, [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }]);
    expect(groups.map((g) => [g.prescription?.id ?? null, g.meds.map((m) => m.id)])).toEqual([
      ['p1', ['c']],
      ['p2', ['a', 'e']],
      [null, ['b', 'd']],
    ]);
  });
});

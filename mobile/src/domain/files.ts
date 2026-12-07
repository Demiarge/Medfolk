export const MAX_PDF_BYTES = 20 * 1024 * 1024;

export type PdfCheck =
  { ok: true; displayName: string } | { ok: false; reason: 'tooBig' | 'notPdf' };

/** Checks a picked file before it's copied in; the name is kept only for display. */
export function checkPdf(
  name: string | null | undefined,
  size: number | null | undefined,
  mimeType?: string | null,
): PdfCheck {
  const cleanName = (name ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim();
  const looksPdf = mimeType === 'application/pdf' || /\.pdf$/i.test(cleanName);
  if (!looksPdf) return { ok: false, reason: 'notPdf' };
  if (size != null && size > MAX_PDF_BYTES) return { ok: false, reason: 'tooBig' };
  return { ok: true, displayName: cleanName || 'prescription.pdf' };
}

/** A file is stored as `<id>.jpg` or `<id>.pdf`; the extension follows the type. */
export function storedFileName(id: string, mimeType: 'image/jpeg' | 'application/pdf'): string {
  return `${id}.${mimeType === 'application/pdf' ? 'pdf' : 'jpg'}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type FileRow = { id: string; ownerType: string; ownerId: string; deletedAt: number | null };

/**
 * Prescription files from before prescriptions were records: owned by a profile or a
 * doctor instead of a prescription. Shown as "Unsorted" so nothing disappears.
 */
export function unsortedPrescriptionFiles<T extends FileRow>(
  files: readonly T[],
  prescriptionIds: ReadonlySet<string>,
): T[] {
  return files.filter(
    (f) => f.deletedAt == null && f.ownerType === 'prescription' && !prescriptionIds.has(f.ownerId),
  );
}

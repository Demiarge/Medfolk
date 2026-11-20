import type { ContactKind } from './constants';

export type ContactLike = {
  id: string;
  ownerType: 'clinic' | 'doctor';
  kind: ContactKind;
  label: string | null;
  value: string;
  sortOrder: number;
  deletedAt: number | null;
};

/**
 * Digits for wa.me. A Bangladeshi mobile written the local way (01XXXXXXXXX) gets the
 * 880 country code; anything else is used as typed, minus spaces and symbols.
 */
export function whatsappDigits(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (/^01\d{9}$/.test(digits)) return `88${digits}`;
  return digits;
}

/** The link that opens the right app, or null when the value can only be copied. */
export function contactUrl(kind: ContactKind, value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  switch (kind) {
    case 'phone': {
      const dial = v.replace(/[^\d+*#]/g, '');
      return dial ? `tel:${dial}` : null;
    }
    case 'whatsapp': {
      const digits = whatsappDigits(v);
      return digits ? `https://wa.me/${digits}` : null;
    }
    case 'email':
      return /^[^\s@]+@[^\s@]+$/.test(v) ? `mailto:${v}` : null;
    case 'website':
      return /^https?:\/\//i.test(v) ? v : `https://${v}`;
    default:
      return null;
  }
}

/** For the call sheet: the clinic's live contacts first, then the doctor's own. */
export function callSheetOrder<T extends ContactLike>(
  clinicContacts: readonly T[],
  doctorContacts: readonly T[],
): T[] {
  const live = (list: readonly T[]) =>
    list.filter((c) => c.deletedAt == null).sort((a, b) => a.sortOrder - b.sortOrder);
  return [...live(clinicContacts), ...live(doctorContacts)];
}

export type ContactDraft = {
  id?: string;
  kind: ContactKind;
  label: string;
  value: string;
};

/** Rows to write for an owner's contact list: blanks dropped, order kept. */
export function normalizeContacts(drafts: readonly ContactDraft[]): ContactDraft[] {
  return drafts
    .map((d) => ({ ...d, label: d.label.trim(), value: d.value.trim() }))
    .filter((d) => d.value.length > 0);
}

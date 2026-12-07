// Stored in the DB as-is. Renaming a value needs a data migration.

// Assigned to new profiles in this order.
export const PROFILE_COLORS = ['sky', 'pink', 'teal', 'violet', 'orange', 'sand'] as const;
export type ProfileColor = (typeof PROFILE_COLORS)[number];

export const DAY_SLOTS = ['morning', 'noon', 'night'] as const;
export type DaySlot = (typeof DAY_SLOTS)[number];

// Minutes after local midnight.
export const DEFAULT_SLOT_MINUTES: Record<DaySlot, number> = {
  morning: 8 * 60,
  noon: 14 * 60,
  night: 21 * 60,
};

export const MEDICINE_SLOT_KINDS = [...DAY_SLOTS, 'custom'] as const;
export type MedicineSlotKind = (typeof MEDICINE_SLOT_KINDS)[number];

export const MEDICINE_TYPES = [
  'tablet',
  'capsule',
  'syrup',
  'injection',
  'drops',
  'cream',
  'spray',
  'other',
] as const;
export type MedicineType = (typeof MEDICINE_TYPES)[number];

// 'use' isn't stock-tracked (creams, sprays).
export const DOSE_UNITS = ['piece', 'ml', 'drop', 'use'] as const;
export type DoseUnit = (typeof DOSE_UNITS)[number];

export const DEFAULT_DOSE_UNIT: Record<MedicineType, DoseUnit> = {
  tablet: 'piece',
  capsule: 'piece',
  syrup: 'ml',
  injection: 'piece',
  drops: 'drop',
  cream: 'use',
  spray: 'use',
  other: 'piece',
};

export const MEAL_TIMINGS = ['before', 'after', 'with', 'any'] as const;
export type MealTiming = (typeof MEAL_TIMINGS)[number];

// Missed/due/upcoming are derived, never stored.
export const DOSE_LOG_STATUSES = ['taken', 'skipped'] as const;
export type DoseLogStatus = (typeof DOSE_LOG_STATUSES)[number];

export const REMINDER_STYLES = ['notification', 'alarm'] as const;
export type ReminderStyle = (typeof REMINDER_STYLES)[number];

export const PACK_UNITS = ['piece', 'ml', 'g', 'bottle', 'tube'] as const;
export type PackUnit = (typeof PACK_UNITS)[number];

export const PHOTO_OWNER_TYPES = ['medicine', 'prescription', 'avatar'] as const;
export type PhotoOwnerType = (typeof PHOTO_OWNER_TYPES)[number];

export const FILE_MIME_TYPES = ['image/jpeg', 'application/pdf'] as const;
export type FileMimeType = (typeof FILE_MIME_TYPES)[number];

export const APPOINTMENT_KINDS = ['visit', 'revisit'] as const;
export type AppointmentKind = (typeof APPOINTMENT_KINDS)[number];

export const CONTACT_OWNER_TYPES = ['clinic', 'doctor'] as const;
export type ContactOwnerType = (typeof CONTACT_OWNER_TYPES)[number];

export const CONTACT_KINDS = ['phone', 'whatsapp', 'email', 'website', 'other'] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];

export const PRESCRIPTION_STATUSES = ['active', 'finished', 'replaced'] as const;
export type PrescriptionStatus = (typeof PRESCRIPTION_STATUSES)[number];

/** Local share state of one profile with one paired phone. See docs/SYNC.md. */
export const SHARE_STATES = ['offer_out', 'offer_in', 'active', 'unshared_in'] as const;
export type ShareState = (typeof SHARE_STATES)[number];

export const REMOVAL_ANSWERS = ['removed', 'kept'] as const;
export type RemovalAnswer = (typeof REMOVAL_ANSWERS)[number];

export const APPEARANCES = ['system', 'light', 'dark'] as const;
export type Appearance = (typeof APPEARANCES)[number];

// See docs/DATA_MODEL.md. Dates are local 'YYYY-MM-DD', times of day are minutes
// after midnight, instants are UTC ms, money is integer minor units.
// No FKs on purpose: synced rows can arrive in any order.
import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import {
  DAY_SLOTS,
  DOSE_LOG_STATUSES,
  DOSE_UNITS,
  MEAL_TIMINGS,
  MEDICINE_SLOT_KINDS,
  MEDICINE_TYPES,
  PACK_UNITS,
  PHOTO_OWNER_TYPES,
  PROFILE_COLORS,
  REMINDER_STYLES,
} from '../domain/constants';

// Function so every table gets its own column builders.
const syncColumns = () => ({
  id: text('id').primaryKey(),
  createdAt: integer('created_at').notNull(),
  updatedAt: text('updated_at').notNull(), // HLC, see sync/hlc.ts
  deletedAt: integer('deleted_at'), // tombstone; synced rows are never hard-deleted
  updatedBy: text('updated_by').notNull(), // device id, breaks HLC ties
  localSeq: integer('local_seq').notNull(), // local only, never synced; sync cursor
});

// --- synced ---

export const profiles = sqliteTable(
  'profiles',
  {
    ...syncColumns(),
    name: text('name').notNull(),
    color: text('color', { enum: PROFILE_COLORS }).notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [index('profiles_local_seq').on(t.localSeq)],
);

// id = `${profileId}:${slot}`
export const profileSlotTimes = sqliteTable(
  'profile_slot_times',
  {
    ...syncColumns(),
    profileId: text('profile_id').notNull(),
    slot: text('slot', { enum: DAY_SLOTS }).notNull(),
    minuteOfDay: integer('minute_of_day').notNull(),
  },
  (t) => [
    index('profile_slot_times_local_seq').on(t.localSeq),
    index('profile_slot_times_profile').on(t.profileId),
  ],
);

export const medicines = sqliteTable(
  'medicines',
  {
    ...syncColumns(),
    profileId: text('profile_id').notNull(),
    name: text('name').notNull(),
    type: text('type', { enum: MEDICINE_TYPES }).notNull(),
    strength: text('strength'),
    notes: text('notes'),
    doseUnit: text('dose_unit', { enum: DOSE_UNITS }).notNull(),
    mealTiming: text('meal_timing', { enum: MEAL_TIMINGS }).notNull().default('any'),
    asNeeded: integer('as_needed', { mode: 'boolean' }).notNull().default(false),
    asNeededAmount: real('as_needed_amount').notNull().default(1),
    courseStartDate: text('course_start_date').notNull(),
    courseDays: integer('course_days'), // null = ongoing
    pausedAt: integer('paused_at'),
    reminderStyle: text('reminder_style', { enum: REMINDER_STYLES })
      .notNull()
      .default('notification'),
    // Hand count. Current stock is derived from this plus later purchases and
    // taken doses, so concurrent edits on two phones can't clobber it.
    stockQty: real('stock_qty'), // null = not tracked
    stockCountedAt: integer('stock_counted_at'),
  },
  (t) => [index('medicines_local_seq').on(t.localSeq), index('medicines_profile').on(t.profileId)],
);

// Fixed slots use id `${medicineId}:${slot}`; custom slots use a UUID.
export const medicineSlots = sqliteTable(
  'medicine_slots',
  {
    ...syncColumns(),
    medicineId: text('medicine_id').notNull(),
    slot: text('slot', { enum: MEDICINE_SLOT_KINDS }).notNull(),
    minuteOfDay: integer('minute_of_day'), // custom slots only
    amount: real('amount').notNull(),
  },
  (t) => [
    index('medicine_slots_local_seq').on(t.localSeq),
    index('medicine_slots_medicine').on(t.medicineId),
  ],
);

// Only taken/skipped are stored. Scheduled doses use the deterministic id
// `${medicineId}|${scheduledDate}|${slotKey}` so two phones hit the same row;
// as-needed doses use a UUID. Undo = tombstone.
export const doseLogs = sqliteTable(
  'dose_logs',
  {
    ...syncColumns(),
    medicineId: text('medicine_id').notNull(),
    profileId: text('profile_id').notNull(),
    slotKey: text('slot_key'), // fixed slot name or custom slot id; null for as-needed
    scheduledDate: text('scheduled_date'),
    scheduledMinute: integer('scheduled_minute'),
    status: text('status', { enum: DOSE_LOG_STATUSES }).notNull(),
    amount: real('amount').notNull(),
    takenAt: integer('taken_at'),
  },
  (t) => [
    index('dose_logs_local_seq').on(t.localSeq),
    index('dose_logs_medicine_date').on(t.medicineId, t.scheduledDate),
    index('dose_logs_profile_date').on(t.profileId, t.scheduledDate),
  ],
);

export const priceEntries = sqliteTable(
  'price_entries',
  {
    ...syncColumns(),
    medicineId: text('medicine_id').notNull(),
    profileId: text('profile_id').notNull(),
    packSize: real('pack_size').notNull(),
    packUnit: text('pack_unit', { enum: PACK_UNITS }).notNull().default('piece'),
    pricePaidMinor: integer('price_paid_minor').notNull(), // per pack
    printedPriceMinor: integer('printed_price_minor'), // per pack
    currency: text('currency').notNull(),
    packsBought: integer('packs_bought').notNull().default(1), // 0 = price noted only
    pharmacyId: text('pharmacy_id'),
    latitude: real('latitude'),
    longitude: real('longitude'),
    purchasedOn: text('purchased_on').notNull(),
    note: text('note'),
    stockAdded: real('stock_added').notNull().default(0), // dose units
  },
  (t) => [
    index('price_entries_local_seq').on(t.localSeq),
    index('price_entries_medicine').on(t.medicineId),
    index('price_entries_profile_date').on(t.profileId, t.purchasedOn),
  ],
);

// id derived from the normalized name so phones converge on one row.
export const pharmacies = sqliteTable(
  'pharmacies',
  {
    ...syncColumns(),
    name: text('name').notNull(),
    latitude: real('latitude'),
    longitude: real('longitude'),
  },
  (t) => [index('pharmacies_local_seq').on(t.localSeq)],
);

// Metadata only; the JPEG lives in the document directory.
export const photos = sqliteTable(
  'photos',
  {
    ...syncColumns(),
    ownerType: text('owner_type', { enum: PHOTO_OWNER_TYPES }).notNull(),
    ownerId: text('owner_id').notNull(), // medicine id, or profile id for prescriptions
    profileId: text('profile_id').notNull(),
    fileName: text('file_name').notNull(),
    byteSize: integer('byte_size').notNull(),
    sha256: text('sha256').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    doctorId: text('doctor_id'),
    appointmentId: text('appointment_id'),
  },
  (t) => [index('photos_local_seq').on(t.localSeq), index('photos_owner').on(t.ownerId)],
);

export const doctors = sqliteTable(
  'doctors',
  {
    ...syncColumns(),
    profileId: text('profile_id').notNull(),
    name: text('name').notNull(),
    specialty: text('specialty'),
    phone: text('phone'),
    notes: text('notes'),
  },
  (t) => [index('doctors_local_seq').on(t.localSeq), index('doctors_profile').on(t.profileId)],
);

export const appointments = sqliteTable(
  'appointments',
  {
    ...syncColumns(),
    profileId: text('profile_id').notNull(),
    doctorId: text('doctor_id'),
    startsAt: integer('starts_at').notNull(),
    notes: text('notes'),
  },
  (t) => [
    index('appointments_local_seq').on(t.localSeq),
    index('appointments_profile_start').on(t.profileId, t.startsAt),
  ],
);

// id = profileId
export const emergencyInfo = sqliteTable(
  'emergency_info',
  {
    ...syncColumns(),
    profileId: text('profile_id').notNull(),
    bloodGroup: text('blood_group'),
    allergies: text('allergies'),
    contactName: text('contact_name'),
    contactPhone: text('contact_phone'),
    notes: text('notes'),
  },
  (t) => [index('emergency_info_local_seq').on(t.localSeq)],
);

// Order matters: sync applies tables in this order.
export const SYNCED_TABLES = {
  profiles,
  profile_slot_times: profileSlotTimes,
  medicines,
  medicine_slots: medicineSlots,
  dose_logs: doseLogs,
  pharmacies,
  price_entries: priceEntries,
  photos,
  doctors,
  appointments,
  emergency_info: emergencyInfo,
} as const;
export type SyncedTableName = keyof typeof SYNCED_TABLES;

// --- local only, never synced ---

// Values are JSON, see settings-model.ts.
export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const profileDevicePrefs = sqliteTable('profile_device_prefs', {
  profileId: text('profile_id').primaryKey(),
  remindOnDevice: integer('remind_on_device', { mode: 'boolean' }).notNull().default(false),
  missedDoseAlerts: integer('missed_dose_alerts', { mode: 'boolean' }).notNull().default(false),
  calendarExport: integer('calendar_export', { mode: 'boolean' }).notNull().default(false),
});

// Shared secrets are in expo-secure-store, not here.
export const peers = sqliteTable('peers', {
  deviceId: text('device_id').primaryKey(),
  name: text('name').notNull(),
  lastHost: text('last_host'),
  lastPort: integer('last_port'),
  pairedAt: integer('paired_at').notNull(),
  lastSyncAt: integer('last_sync_at'),
  lastSyncChanges: integer('last_sync_changes'),
});

export const syncState = sqliteTable('sync_state', {
  peerId: text('peer_id').primaryKey(),
  receivedSeq: integer('received_seq').notNull().default(0), // peer's local_seq merged so far
  sentSeq: integer('sent_seq').notNull().default(0), // our local_seq the peer has acked
});

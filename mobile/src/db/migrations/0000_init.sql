CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `appointments` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`profile_id` text NOT NULL,
	`doctor_id` text,
	`starts_at` integer NOT NULL,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `appointments_local_seq` ON `appointments` (`local_seq`);--> statement-breakpoint
CREATE INDEX `appointments_profile_start` ON `appointments` (`profile_id`,`starts_at`);--> statement-breakpoint
CREATE TABLE `doctors` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`profile_id` text NOT NULL,
	`name` text NOT NULL,
	`specialty` text,
	`phone` text,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `doctors_local_seq` ON `doctors` (`local_seq`);--> statement-breakpoint
CREATE INDEX `doctors_profile` ON `doctors` (`profile_id`);--> statement-breakpoint
CREATE TABLE `dose_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`medicine_id` text NOT NULL,
	`profile_id` text NOT NULL,
	`slot_key` text,
	`scheduled_date` text,
	`scheduled_minute` integer,
	`status` text NOT NULL,
	`amount` real NOT NULL,
	`taken_at` integer
);
--> statement-breakpoint
CREATE INDEX `dose_logs_local_seq` ON `dose_logs` (`local_seq`);--> statement-breakpoint
CREATE INDEX `dose_logs_medicine_date` ON `dose_logs` (`medicine_id`,`scheduled_date`);--> statement-breakpoint
CREATE INDEX `dose_logs_profile_date` ON `dose_logs` (`profile_id`,`scheduled_date`);--> statement-breakpoint
CREATE TABLE `emergency_info` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`profile_id` text NOT NULL,
	`blood_group` text,
	`allergies` text,
	`contact_name` text,
	`contact_phone` text,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `emergency_info_local_seq` ON `emergency_info` (`local_seq`);--> statement-breakpoint
CREATE TABLE `medicine_slots` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`medicine_id` text NOT NULL,
	`slot` text NOT NULL,
	`minute_of_day` integer,
	`amount` real NOT NULL
);
--> statement-breakpoint
CREATE INDEX `medicine_slots_local_seq` ON `medicine_slots` (`local_seq`);--> statement-breakpoint
CREATE INDEX `medicine_slots_medicine` ON `medicine_slots` (`medicine_id`);--> statement-breakpoint
CREATE TABLE `medicines` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`profile_id` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`strength` text,
	`notes` text,
	`dose_unit` text NOT NULL,
	`meal_timing` text DEFAULT 'any' NOT NULL,
	`as_needed` integer DEFAULT false NOT NULL,
	`as_needed_amount` real DEFAULT 1 NOT NULL,
	`course_start_date` text NOT NULL,
	`course_days` integer,
	`paused_at` integer,
	`reminder_style` text DEFAULT 'notification' NOT NULL,
	`stock_qty` real,
	`stock_counted_at` integer
);
--> statement-breakpoint
CREATE INDEX `medicines_local_seq` ON `medicines` (`local_seq`);--> statement-breakpoint
CREATE INDEX `medicines_profile` ON `medicines` (`profile_id`);--> statement-breakpoint
CREATE TABLE `peers` (
	`device_id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`last_host` text,
	`last_port` integer,
	`paired_at` integer NOT NULL,
	`last_sync_at` integer,
	`last_sync_changes` integer
);
--> statement-breakpoint
CREATE TABLE `pharmacies` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`name` text NOT NULL,
	`latitude` real,
	`longitude` real
);
--> statement-breakpoint
CREATE INDEX `pharmacies_local_seq` ON `pharmacies` (`local_seq`);--> statement-breakpoint
CREATE TABLE `photos` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`owner_type` text NOT NULL,
	`owner_id` text NOT NULL,
	`profile_id` text NOT NULL,
	`file_name` text NOT NULL,
	`byte_size` integer NOT NULL,
	`sha256` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`doctor_id` text,
	`appointment_id` text
);
--> statement-breakpoint
CREATE INDEX `photos_local_seq` ON `photos` (`local_seq`);--> statement-breakpoint
CREATE INDEX `photos_owner` ON `photos` (`owner_id`);--> statement-breakpoint
CREATE TABLE `price_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`medicine_id` text NOT NULL,
	`profile_id` text NOT NULL,
	`pack_size` real NOT NULL,
	`pack_unit` text DEFAULT 'piece' NOT NULL,
	`price_paid_minor` integer NOT NULL,
	`printed_price_minor` integer,
	`currency` text NOT NULL,
	`packs_bought` integer DEFAULT 1 NOT NULL,
	`pharmacy_id` text,
	`latitude` real,
	`longitude` real,
	`purchased_on` text NOT NULL,
	`note` text,
	`stock_added` real DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `price_entries_local_seq` ON `price_entries` (`local_seq`);--> statement-breakpoint
CREATE INDEX `price_entries_medicine` ON `price_entries` (`medicine_id`);--> statement-breakpoint
CREATE INDEX `price_entries_profile_date` ON `price_entries` (`profile_id`,`purchased_on`);--> statement-breakpoint
CREATE TABLE `profile_device_prefs` (
	`profile_id` text PRIMARY KEY NOT NULL,
	`remind_on_device` integer DEFAULT false NOT NULL,
	`missed_dose_alerts` integer DEFAULT false NOT NULL,
	`calendar_export` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `profile_slot_times` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`profile_id` text NOT NULL,
	`slot` text NOT NULL,
	`minute_of_day` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `profile_slot_times_local_seq` ON `profile_slot_times` (`local_seq`);--> statement-breakpoint
CREATE INDEX `profile_slot_times_profile` ON `profile_slot_times` (`profile_id`);--> statement-breakpoint
CREATE TABLE `profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `profiles_local_seq` ON `profiles` (`local_seq`);--> statement-breakpoint
CREATE TABLE `sync_state` (
	`peer_id` text PRIMARY KEY NOT NULL,
	`received_seq` integer DEFAULT 0 NOT NULL,
	`sent_seq` integer DEFAULT 0 NOT NULL
);

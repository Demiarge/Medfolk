CREATE TABLE `clinics` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`profile_id` text NOT NULL,
	`name` text NOT NULL,
	`branch` text,
	`address` text,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `clinics_local_seq` ON `clinics` (`local_seq`);--> statement-breakpoint
CREATE INDEX `clinics_profile` ON `clinics` (`profile_id`);--> statement-breakpoint
CREATE TABLE `contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`profile_id` text NOT NULL,
	`owner_type` text NOT NULL,
	`owner_id` text NOT NULL,
	`kind` text NOT NULL,
	`label` text,
	`value` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `contacts_local_seq` ON `contacts` (`local_seq`);--> statement-breakpoint
CREATE INDEX `contacts_owner` ON `contacts` (`owner_id`);--> statement-breakpoint
CREATE TABLE `prescriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`profile_id` text NOT NULL,
	`doctor_id` text,
	`clinic_id` text,
	`issued_on` text NOT NULL,
	`title` text NOT NULL,
	`notes` text,
	`status` text DEFAULT 'active' NOT NULL,
	`replaces_id` text
);
--> statement-breakpoint
CREATE INDEX `prescriptions_local_seq` ON `prescriptions` (`local_seq`);--> statement-breakpoint
CREATE INDEX `prescriptions_profile` ON `prescriptions` (`profile_id`);--> statement-breakpoint
CREATE TABLE `profile_shares` (
	`profile_id` text NOT NULL,
	`peer_id` text NOT NULL,
	`state` text NOT NULL,
	`direction` text NOT NULL,
	`profile_name` text DEFAULT '' NOT NULL,
	`notify` text,
	`shared_at` integer,
	`backfill_done` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`profile_id`, `peer_id`)
);
--> statement-breakpoint
ALTER TABLE `appointments` ADD `kind` text DEFAULT 'visit' NOT NULL;--> statement-breakpoint
ALTER TABLE `appointments` ADD `visit_date` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `appointments` ADD `visit_minute` integer;--> statement-breakpoint
ALTER TABLE `appointments` ADD `prescription_id` text;--> statement-breakpoint
ALTER TABLE `appointments` ADD `clinic_id` text;--> statement-breakpoint
ALTER TABLE `appointments` ADD `reminder_offsets_days` text DEFAULT '[1,0]' NOT NULL;--> statement-breakpoint
ALTER TABLE `appointments` ADD `reminder_minute` integer DEFAULT 540 NOT NULL;--> statement-breakpoint
ALTER TABLE `appointments` ADD `done_at` integer;--> statement-breakpoint
ALTER TABLE `doctors` ADD `clinic_id` text;--> statement-breakpoint
ALTER TABLE `medicine_slots` ADD `profile_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `medicines` ADD `prescription_id` text;--> statement-breakpoint
ALTER TABLE `photos` ADD `mime_type` text DEFAULT 'image/jpeg' NOT NULL;--> statement-breakpoint
ALTER TABLE `photos` ADD `display_name` text;--> statement-breakpoint
ALTER TABLE `profile_device_prefs` ADD `calendar_alerts` integer DEFAULT true NOT NULL;--> statement-breakpoint
UPDATE `medicine_slots` SET `profile_id` = (SELECT `profile_id` FROM `medicines` WHERE `medicines`.`id` = `medicine_slots`.`medicine_id`) WHERE `profile_id` = '';--> statement-breakpoint
UPDATE `appointments` SET `visit_date` = date(`starts_at` / 1000, 'unixepoch', 'localtime'), `visit_minute` = CAST(strftime('%H', `starts_at` / 1000, 'unixepoch', 'localtime') AS integer) * 60 + CAST(strftime('%M', `starts_at` / 1000, 'unixepoch', 'localtime') AS integer) WHERE `visit_date` = '';--> statement-breakpoint
INSERT OR IGNORE INTO `contacts` (`id`, `created_at`, `updated_at`, `deleted_at`, `updated_by`, `local_seq`, `profile_id`, `owner_type`, `owner_id`, `kind`, `label`, `value`, `sort_order`) SELECT 'doctor-phone:' || `id`, `created_at`, `updated_at`, `deleted_at`, `updated_by`, `local_seq`, `profile_id`, 'doctor', `id`, 'phone', NULL, trim(`phone`), 0 FROM `doctors` WHERE `phone` IS NOT NULL AND trim(`phone`) <> '';--> statement-breakpoint
INSERT OR IGNORE INTO `profile_shares` (`profile_id`, `peer_id`, `state`, `direction`, `profile_name`, `notify`, `shared_at`, `backfill_done`) SELECT `profiles`.`id`, `peers`.`device_id`, 'active', 'out', `profiles`.`name`, NULL, `peers`.`paired_at`, 1 FROM `profiles`, `peers` WHERE `profiles`.`deleted_at` IS NULL;

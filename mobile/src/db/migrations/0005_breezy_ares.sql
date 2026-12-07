CREATE TABLE `profile_holders` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`profile_id` text NOT NULL,
	`device_id` text NOT NULL,
	`device_name` text NOT NULL,
	`links` text DEFAULT '[]' NOT NULL,
	`synced_on` text
);
--> statement-breakpoint
CREATE INDEX `profile_holders_local_seq` ON `profile_holders` (`local_seq`);--> statement-breakpoint
CREATE INDEX `profile_holders_profile` ON `profile_holders` (`profile_id`);--> statement-breakpoint
CREATE TABLE `removal_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` integer,
	`updated_by` text NOT NULL,
	`local_seq` integer NOT NULL,
	`profile_id` text NOT NULL,
	`target_id` text NOT NULL,
	`asked_id` text NOT NULL,
	`by_id` text NOT NULL,
	`by_name` text NOT NULL,
	`answer` text,
	`answered_at` integer
);
--> statement-breakpoint
CREATE INDEX `removal_requests_local_seq` ON `removal_requests` (`local_seq`);
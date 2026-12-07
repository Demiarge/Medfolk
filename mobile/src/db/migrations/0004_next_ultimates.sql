CREATE TABLE `relay_peers` (
	`peer_id` text PRIMARY KEY NOT NULL,
	`state` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `peers` ADD `last_sync_via` text;
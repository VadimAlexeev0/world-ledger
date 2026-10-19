CREATE TABLE `ledger_version` (
	`slot` text PRIMARY KEY,
	`name` text NOT NULL,
	`pipeline` text DEFAULT 'classic' NOT NULL,
	`generation` integer DEFAULT 0 NOT NULL,
	`starts_at` integer NOT NULL,
	`copied_at` integer DEFAULT 0 NOT NULL,
	`copied_id` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `document_updated_idx` ON `document` (`updated_at`,`id`);
CREATE TABLE `teacher_run` (
	`id` text PRIMARY KEY,
	`status` text NOT NULL,
	`started_by` text NOT NULL,
	`reason` text,
	`cases` text DEFAULT '[]' NOT NULL,
	`lessons` text DEFAULT '[]' NOT NULL,
	`replays` text DEFAULT '[]' NOT NULL,
	`code_proposals` text DEFAULT '[]' NOT NULL,
	`summary` text,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`error` text,
	`started_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`ended_at` integer
);
--> statement-breakpoint
ALTER TABLE `owner_case` ADD `seen_by` text;--> statement-breakpoint
CREATE INDEX `owner_case_seen_idx` ON `owner_case` (`seen_by`,`agent`);--> statement-breakpoint
CREATE INDEX `teacher_run_started_idx` ON `teacher_run` (`started_at`);
CREATE TABLE `advisor_run` (
	`id` text PRIMARY KEY,
	`base_run_id` text NOT NULL,
	`base_column_id` text NOT NULL,
	`run_id` text,
	`agent` text NOT NULL,
	`goal` text NOT NULL,
	`max_rounds` integer NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	`outcome` text,
	`stop_requested` integer DEFAULT false NOT NULL,
	`rounds` text DEFAULT '[]' NOT NULL,
	`best_version_id` text,
	`best_column_id` text,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`started_by` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`ended_at` integer,
	CONSTRAINT `fk_advisor_run_base_run_id_playground_run_id_fk` FOREIGN KEY (`base_run_id`) REFERENCES `playground_run`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `advisor_run_base_idx` ON `advisor_run` (`base_run_id`,`created_at`);
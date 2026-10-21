CREATE TABLE `playground_column` (
	`id` text PRIMARY KEY,
	`run_id` text NOT NULL,
	`position` integer NOT NULL,
	`label` text NOT NULL,
	`config` text NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	`outcome` text,
	`turns` integer DEFAULT 0 NOT NULL,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`seed` text,
	`outputs_key` text,
	`started_at` integer,
	`ended_at` integer,
	CONSTRAINT `fk_playground_column_run_id_playground_run_id_fk` FOREIGN KEY (`run_id`) REFERENCES `playground_run`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `playground_run` (
	`id` text PRIMARY KEY,
	`subject_kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`snapshot_id` text,
	`started_by` text NOT NULL,
	`note` text,
	`status` text DEFAULT 'waiting' NOT NULL,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`ended_at` integer
);
--> statement-breakpoint
CREATE TABLE `playground_session` (
	`id` text PRIMARY KEY,
	`column_id` text NOT NULL,
	`agent` text NOT NULL,
	`subject_kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`model` text,
	`status` text DEFAULT 'running' NOT NULL,
	`outcome` text,
	`turns` integer DEFAULT 0 NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`started_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`ended_at` integer,
	`transcript_key` text,
	CONSTRAINT `fk_playground_session_column_id_playground_column_id_fk` FOREIGN KEY (`column_id`) REFERENCES `playground_column`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `prompt_version` (
	`id` text PRIMARY KEY,
	`agent` text NOT NULL,
	`name` text NOT NULL,
	`parent` text NOT NULL,
	`parts` text NOT NULL,
	`author` text NOT NULL,
	`reason` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `playground_column_run_idx` ON `playground_column` (`run_id`);--> statement-breakpoint
CREATE INDEX `playground_run_created_idx` ON `playground_run` (`created_at`);--> statement-breakpoint
CREATE INDEX `playground_session_column_idx` ON `playground_session` (`column_id`);--> statement-breakpoint
CREATE INDEX `prompt_version_agent_idx` ON `prompt_version` (`agent`,`created_at`);
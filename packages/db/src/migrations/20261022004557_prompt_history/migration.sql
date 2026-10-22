CREATE TABLE `prompt_live` (
	`agent` text PRIMARY KEY,
	`revision_id` text NOT NULL,
	`since` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `prompt_revision` (
	`id` text PRIMARY KEY,
	`agent` text NOT NULL,
	`n` integer NOT NULL,
	`parent_id` text,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`title` text NOT NULL,
	`why` text,
	`parts` text NOT NULL,
	`changed` text DEFAULT '[]' NOT NULL,
	`edits` text,
	`shipped` text NOT NULL,
	`code_parts` text,
	`author` text NOT NULL,
	`cases` text DEFAULT '[]' NOT NULL,
	`evidence` text,
	`conflicts` text,
	`decided_by` text,
	`decided_why` text,
	`decided_at` integer,
	`live_at` integer,
	`retired_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `agent_session` ADD `prompt_revision` text;--> statement-breakpoint
CREATE UNIQUE INDEX `prompt_revision_agent_n_idx` ON `prompt_revision` (`agent`,`n`);--> statement-breakpoint
CREATE INDEX `prompt_revision_agent_status_idx` ON `prompt_revision` (`agent`,`status`);
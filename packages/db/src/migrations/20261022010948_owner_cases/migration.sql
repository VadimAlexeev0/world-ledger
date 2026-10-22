CREATE TABLE `owner_case` (
	`id` text PRIMARY KEY,
	`action` text NOT NULL,
	`status` text NOT NULL,
	`subject_kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`subject_label` text,
	`reason` text NOT NULL,
	`fault` text NOT NULL,
	`scope` text NOT NULL,
	`author` text NOT NULL,
	`agent` text,
	`session_id` text,
	`model` text,
	`prompt_revision` text,
	`source_id` text,
	`story_id` text,
	`entity_ids` text DEFAULT '[]' NOT NULL,
	`kind_key` text,
	`before` text,
	`after` text,
	`outcome` text,
	`lesson_revision` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`done_at` integer
);
--> statement-breakpoint
CREATE INDEX `owner_case_created_idx` ON `owner_case` (`created_at`);--> statement-breakpoint
CREATE INDEX `owner_case_agent_idx` ON `owner_case` (`agent`,`created_at`);--> statement-breakpoint
CREATE INDEX `owner_case_subject_idx` ON `owner_case` (`subject_kind`,`subject_id`);--> statement-breakpoint
CREATE INDEX `owner_case_source_idx` ON `owner_case` (`source_id`,`created_at`);
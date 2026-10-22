CREATE TABLE `case_use` (
	`case_id` text NOT NULL,
	`session_id` text NOT NULL,
	`agent` text NOT NULL,
	`subject_id` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `case_use_pk` PRIMARY KEY(`case_id`, `session_id`)
);
--> statement-breakpoint
CREATE INDEX `case_use_session_idx` ON `case_use` (`session_id`);--> statement-breakpoint
CREATE INDEX `owner_case_scope_idx` ON `owner_case` (`agent`,`scope`,`kind_key`,`created_at`);--> statement-breakpoint
CREATE INDEX `owner_case_story_idx` ON `owner_case` (`story_id`,`created_at`);
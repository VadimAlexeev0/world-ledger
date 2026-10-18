CREATE TABLE `entity_pair` (
	`entity_a` text NOT NULL,
	`entity_b` text NOT NULL,
	`verdict` text DEFAULT 'pending' NOT NULL,
	`reason` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`judged_at` integer,
	CONSTRAINT `entity_pair_pk` PRIMARY KEY(`entity_a`, `entity_b`),
	CONSTRAINT `fk_entity_pair_entity_a_entity_id_fk` FOREIGN KEY (`entity_a`) REFERENCES `entity`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_entity_pair_entity_b_entity_id_fk` FOREIGN KEY (`entity_b`) REFERENCES `entity`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `claim` ADD `time_start` integer;--> statement-breakpoint
ALTER TABLE `claim` ADD `time_precision` text;--> statement-breakpoint
CREATE INDEX `entity_pair_verdict_idx` ON `entity_pair` (`verdict`,`created_at`);
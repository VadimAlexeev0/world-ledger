CREATE TABLE `document_sketch` (
	`document_id` text PRIMARY KEY,
	`source_id` text NOT NULL,
	`signature` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_document_sketch_document_id_document_id_fk` FOREIGN KEY (`document_id`) REFERENCES `document`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `document_sketch_source_idx` ON `document_sketch` (`source_id`,`created_at`);
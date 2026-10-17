-- Hand-edited: SQLite needs a default to add a NOT NULL column, and drizzle-kit omitted the partial index change.
ALTER TABLE `assessment` ADD `basis_updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `integration_receipt` ADD `effects` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `integration_receipt` ADD `effects_applied_at` integer;--> statement-breakpoint
DROP INDEX IF EXISTS `entity_type_name_key`;--> statement-breakpoint
CREATE UNIQUE INDEX `entity_type_name_key` ON `entity` (`type`,`name_key`) WHERE "entity"."qid" is null;

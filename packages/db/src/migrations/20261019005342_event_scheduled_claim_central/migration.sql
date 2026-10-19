ALTER TABLE `claim` ADD `central` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `claim` ADD `quantity` text;--> statement-breakpoint
ALTER TABLE `event` ADD `scheduled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `topic` ADD `name_key` text;--> statement-breakpoint
CREATE INDEX `event_scheduled_idx` ON `event` (`scheduled`,`time_start`);--> statement-breakpoint
CREATE UNIQUE INDEX `topic_name_key_idx` ON `topic` (`name_key`);
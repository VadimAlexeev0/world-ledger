CREATE TABLE `invite` (
	`email` text PRIMARY KEY,
	`role` text DEFAULT 'reader' NOT NULL,
	`invited_by` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_invite_invited_by_user_id_fk` FOREIGN KEY (`invited_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `setting` (
	`key` text PRIMARY KEY,
	`value` text NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `account` (
	`id` text PRIMARY KEY,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_account_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `rate_limit` (
	`id` text PRIMARY KEY,
	`key` text NOT NULL UNIQUE,
	`count` integer NOT NULL,
	`last_request` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL UNIQUE,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`impersonated_by` text,
	`user_id` text NOT NULL,
	CONSTRAINT `fk_session_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`email` text NOT NULL UNIQUE,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`role` text,
	`banned` integer DEFAULT false,
	`ban_reason` text,
	`ban_expires` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `document` (
	`id` text PRIMARY KEY,
	`source_id` text NOT NULL,
	`url` text NOT NULL,
	`fingerprint` text NOT NULL UNIQUE,
	`title` text,
	`byline` text,
	`language` text,
	`published_at` integer,
	`status` text DEFAULT 'discovered' NOT NULL,
	`failure_reason` text,
	`fetch_attempts` integer DEFAULT 0 NOT NULL,
	`body_key` text,
	`body_chars` integer,
	`body_hash` text,
	`discovered_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`fetched_at` integer,
	`processed_at` integer,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_document_source_id_source_id_fk` FOREIGN KEY (`source_id`) REFERENCES `source`(`id`)
);
--> statement-breakpoint
CREATE TABLE `document_sketch` (
	`document_id` text PRIMARY KEY,
	`source_id` text NOT NULL,
	`signature` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_document_sketch_document_id_document_id_fk` FOREIGN KEY (`document_id`) REFERENCES `document`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `ingest_run` (
	`id` text PRIMARY KEY,
	`source_id` text NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer NOT NULL,
	`feed_items` integer NOT NULL,
	`discovered` integer NOT NULL,
	`error` text,
	CONSTRAINT `fk_ingest_run_source_id_source_id_fk` FOREIGN KEY (`source_id`) REFERENCES `source`(`id`)
);
--> statement-breakpoint
CREATE TABLE `source` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`homepage` text NOT NULL,
	`kind` text NOT NULL,
	`origin_group` text NOT NULL,
	`bloc` text NOT NULL,
	`country` text NOT NULL,
	`language` text NOT NULL,
	`feeds` text NOT NULL,
	`fetch_mode` text DEFAULT 'direct' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`paused` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `agent_session` (
	`id` text PRIMARY KEY,
	`agent` text NOT NULL,
	`subject_kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`outcome` text,
	`turns` integer DEFAULT 0 NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`cached_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`reasoning_tokens` integer DEFAULT 0 NOT NULL,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`check_changes` integer DEFAULT 0 NOT NULL,
	`transcript_key` text,
	`started_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`ended_at` integer
);
--> statement-breakpoint
CREATE TABLE `agent_turn` (
	`session_id` text NOT NULL,
	`n` integer NOT NULL,
	`phase` text NOT NULL,
	`model` text NOT NULL,
	`provider` text,
	`effort` text,
	`input_tokens` integer NOT NULL,
	`cached_tokens` integer NOT NULL,
	`output_tokens` integer NOT NULL,
	`reasoning_tokens` integer NOT NULL,
	`cost_usd` real NOT NULL,
	`latency_ms` integer NOT NULL,
	`stop_reason` text,
	`outcome` text NOT NULL,
	`errors` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `agent_turn_pk` PRIMARY KEY(`session_id`, `n`),
	CONSTRAINT `fk_agent_turn_session_id_agent_session_id_fk` FOREIGN KEY (`session_id`) REFERENCES `agent_session`(`id`)
);
--> statement-breakpoint
CREATE TABLE `assertion` (
	`id` text PRIMARY KEY,
	`claim_id` text NOT NULL,
	`document_id` text NOT NULL,
	`source_id` text NOT NULL,
	`actor_entity_id` text,
	`actor_label` text NOT NULL,
	`relay_chain` text NOT NULL,
	`stance` text NOT NULL,
	`sentences` text NOT NULL,
	`splitter` text NOT NULL,
	`text` text NOT NULL,
	`text_english` text,
	`language` text,
	`start` integer NOT NULL,
	`end` integer NOT NULL,
	`quoted` integer DEFAULT false NOT NULL,
	`visibility` text DEFAULT 'visible' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_assertion_claim_id_claim_id_fk` FOREIGN KEY (`claim_id`) REFERENCES `claim`(`id`),
	CONSTRAINT `fk_assertion_document_id_document_id_fk` FOREIGN KEY (`document_id`) REFERENCES `document`(`id`),
	CONSTRAINT `fk_assertion_source_id_source_id_fk` FOREIGN KEY (`source_id`) REFERENCES `source`(`id`),
	CONSTRAINT `fk_assertion_actor_entity_id_entity_id_fk` FOREIGN KEY (`actor_entity_id`) REFERENCES `entity`(`id`)
);
--> statement-breakpoint
CREATE TABLE `assessment` (
	`id` text PRIMARY KEY,
	`claim_id` text NOT NULL,
	`dimensions` text NOT NULL,
	`incentives` text NOT NULL,
	`rationale` text NOT NULL,
	`label` text NOT NULL,
	`rules_version` text NOT NULL,
	`evidence_key` text NOT NULL,
	`session_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_assessment_claim_id_claim_id_fk` FOREIGN KEY (`claim_id`) REFERENCES `claim`(`id`)
);
--> statement-breakpoint
CREATE TABLE `change` (
	`seq` integer PRIMARY KEY,
	`kind` text NOT NULL,
	`actor` text NOT NULL,
	`key` text NOT NULL UNIQUE,
	`touched` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `claim` (
	`id` text PRIMARY KEY,
	`event_id` text NOT NULL,
	`proposition` text NOT NULL,
	`modality` text NOT NULL,
	`central` integer DEFAULT false NOT NULL,
	`self_attested` integer DEFAULT false NOT NULL,
	`high_impact` text,
	`quantity` text,
	`time_start` integer,
	`time_precision` text,
	`label` text,
	`label_changed_at` integer,
	`judged_key` text,
	`merged_into` text,
	`visibility` text DEFAULT 'visible' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_claim_event_id_event_id_fk` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`)
);
--> statement-breakpoint
CREATE TABLE `claim_relation` (
	`claim_id` text NOT NULL,
	`other_claim_id` text NOT NULL,
	`kind` text NOT NULL,
	CONSTRAINT `claim_relation_pk` PRIMARY KEY(`claim_id`, `other_claim_id`),
	CONSTRAINT `fk_claim_relation_claim_id_claim_id_fk` FOREIGN KEY (`claim_id`) REFERENCES `claim`(`id`),
	CONSTRAINT `fk_claim_relation_other_claim_id_claim_id_fk` FOREIGN KEY (`other_claim_id`) REFERENCES `claim`(`id`)
);
--> statement-breakpoint
CREATE TABLE `correction` (
	`id` text PRIMARY KEY,
	`subject_kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`action` text NOT NULL,
	`payload` text,
	`status` text NOT NULL,
	`author` text NOT NULL,
	`reason` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`decided_at` integer
);
--> statement-breakpoint
CREATE TABLE `edition` (
	`subject_kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`revision` integer NOT NULL,
	`body` text NOT NULL,
	`session_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `edition_pk` PRIMARY KEY(`subject_kind`, `subject_id`, `revision`)
);
--> statement-breakpoint
CREATE TABLE `entity` (
	`id` text PRIMARY KEY,
	`type` text NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`qid` text UNIQUE,
	`description` text,
	`wikidata_description` text,
	`country` text,
	`image` text,
	`longitude` real,
	`latitude` real,
	`merged_into` text,
	`visibility` text DEFAULT 'visible' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `entity_alias` (
	`alias_key` text NOT NULL,
	`entity_id` text NOT NULL,
	`alias` text NOT NULL,
	`language` text,
	CONSTRAINT `entity_alias_pk` PRIMARY KEY(`alias_key`, `entity_id`),
	CONSTRAINT `fk_entity_alias_entity_id_entity_id_fk` FOREIGN KEY (`entity_id`) REFERENCES `entity`(`id`)
);
--> statement-breakpoint
CREATE TABLE `event` (
	`id` text PRIMARY KEY,
	`story_id` text NOT NULL,
	`headline` text NOT NULL,
	`type` text NOT NULL,
	`family` text NOT NULL,
	`place_entity_id` text,
	`place_label` text,
	`country` text,
	`time_start` integer NOT NULL,
	`time_end` integer,
	`time_precision` text NOT NULL,
	`impact` text NOT NULL,
	`scheduled` integer DEFAULT false NOT NULL,
	`background` integer DEFAULT false NOT NULL,
	`merged_into` text,
	`visibility` text DEFAULT 'visible' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_event_story_id_story_id_fk` FOREIGN KEY (`story_id`) REFERENCES `story`(`id`),
	CONSTRAINT `fk_event_place_entity_id_entity_id_fk` FOREIGN KEY (`place_entity_id`) REFERENCES `entity`(`id`)
);
--> statement-breakpoint
CREATE TABLE `event_entity` (
	`event_id` text NOT NULL,
	`entity_id` text NOT NULL,
	`role` text NOT NULL,
	CONSTRAINT `event_entity_pk` PRIMARY KEY(`event_id`, `entity_id`, `role`),
	CONSTRAINT `fk_event_entity_event_id_event_id_fk` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`),
	CONSTRAINT `fk_event_entity_entity_id_entity_id_fk` FOREIGN KEY (`entity_id`) REFERENCES `entity`(`id`)
);
--> statement-breakpoint
CREATE TABLE `event_link` (
	`from_event_id` text NOT NULL,
	`to_event_id` text NOT NULL,
	`type` text NOT NULL,
	`rationale` text NOT NULL,
	CONSTRAINT `event_link_pk` PRIMARY KEY(`from_event_id`, `to_event_id`, `type`),
	CONSTRAINT `fk_event_link_from_event_id_event_id_fk` FOREIGN KEY (`from_event_id`) REFERENCES `event`(`id`),
	CONSTRAINT `fk_event_link_to_event_id_event_id_fk` FOREIGN KEY (`to_event_id`) REFERENCES `event`(`id`)
);
--> statement-breakpoint
CREATE TABLE `feed_entry` (
	`id` text PRIMARY KEY,
	`story_id` text NOT NULL,
	`event_id` text,
	`kind` text NOT NULL,
	`headline` text NOT NULL,
	`claim_ids` text NOT NULL,
	`impact` text NOT NULL,
	`session_id` text,
	`visibility` text DEFAULT 'visible' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_feed_entry_story_id_story_id_fk` FOREIGN KEY (`story_id`) REFERENCES `story`(`id`),
	CONSTRAINT `fk_feed_entry_event_id_event_id_fk` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`)
);
--> statement-breakpoint
CREATE TABLE `marker` (
	`id` text PRIMARY KEY,
	`subject_kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`kind` text NOT NULL,
	`origin` text NOT NULL,
	`reason` text NOT NULL,
	`evidence` text,
	`priority` integer DEFAULT 2 NOT NULL,
	`note` text,
	`status` text DEFAULT 'open' NOT NULL,
	`dismissal` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`resolved_at` integer
);
--> statement-breakpoint
CREATE TABLE `relation` (
	`id` text PRIMARY KEY,
	`subject_id` text NOT NULL,
	`type` text NOT NULL,
	`object_id` text NOT NULL,
	`valid_from` text,
	`valid_to` text,
	`proposed_reason` text,
	`label` text,
	`visibility` text DEFAULT 'visible' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_relation_subject_id_entity_id_fk` FOREIGN KEY (`subject_id`) REFERENCES `entity`(`id`),
	CONSTRAINT `fk_relation_object_id_entity_id_fk` FOREIGN KEY (`object_id`) REFERENCES `entity`(`id`)
);
--> statement-breakpoint
CREATE TABLE `relation_claim` (
	`relation_id` text NOT NULL,
	`claim_id` text NOT NULL,
	`stance` text NOT NULL,
	CONSTRAINT `relation_claim_pk` PRIMARY KEY(`relation_id`, `claim_id`),
	CONSTRAINT `fk_relation_claim_relation_id_relation_id_fk` FOREIGN KEY (`relation_id`) REFERENCES `relation`(`id`),
	CONSTRAINT `fk_relation_claim_claim_id_claim_id_fk` FOREIGN KEY (`claim_id`) REFERENCES `claim`(`id`)
);
--> statement-breakpoint
CREATE TABLE `story` (
	`id` text PRIMARY KEY,
	`title` text NOT NULL,
	`status` text DEFAULT 'developing' NOT NULL,
	`significance` integer DEFAULT 2 NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`dirty_since` integer,
	`dirty_impact` text,
	`editing_since` integer,
	`last_material_at` integer,
	`merged_into` text,
	`visibility` text DEFAULT 'visible' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `story_card` (
	`story_id` text PRIMARY KEY,
	`card` text NOT NULL,
	`topic_ids` text NOT NULL,
	`significance` integer NOT NULL,
	`impact` text NOT NULL,
	`origins` integer NOT NULL,
	`last_material_at` integer NOT NULL,
	`visible` integer DEFAULT true NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_story_card_story_id_story_id_fk` FOREIGN KEY (`story_id`) REFERENCES `story`(`id`)
);
--> statement-breakpoint
CREATE TABLE `story_link` (
	`from_story_id` text NOT NULL,
	`to_story_id` text NOT NULL,
	`type` text NOT NULL,
	`rationale` text NOT NULL,
	CONSTRAINT `story_link_pk` PRIMARY KEY(`from_story_id`, `to_story_id`, `type`),
	CONSTRAINT `fk_story_link_from_story_id_story_id_fk` FOREIGN KEY (`from_story_id`) REFERENCES `story`(`id`),
	CONSTRAINT `fk_story_link_to_story_id_story_id_fk` FOREIGN KEY (`to_story_id`) REFERENCES `story`(`id`)
);
--> statement-breakpoint
CREATE TABLE `story_topic` (
	`story_id` text NOT NULL,
	`topic_id` text NOT NULL,
	CONSTRAINT `story_topic_pk` PRIMARY KEY(`story_id`, `topic_id`),
	CONSTRAINT `fk_story_topic_story_id_story_id_fk` FOREIGN KEY (`story_id`) REFERENCES `story`(`id`),
	CONSTRAINT `fk_story_topic_topic_id_topic_id_fk` FOREIGN KEY (`topic_id`) REFERENCES `topic`(`id`)
);
--> statement-breakpoint
CREATE TABLE `topic` (
	`id` text PRIMARY KEY,
	`slug` text NOT NULL UNIQUE,
	`name` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `account_userId_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE INDEX `session_userId_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);--> statement-breakpoint
CREATE INDEX `document_source_idx` ON `document` (`source_id`,`discovered_at`);--> statement-breakpoint
CREATE INDEX `document_status_idx` ON `document` (`status`,`discovered_at`);--> statement-breakpoint
CREATE INDEX `document_sketch_source_idx` ON `document_sketch` (`source_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ingest_run_source_idx` ON `ingest_run` (`source_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `agent_session_subject_idx` ON `agent_session` (`subject_kind`,`subject_id`);--> statement-breakpoint
CREATE INDEX `agent_session_started_idx` ON `agent_session` (`started_at`);--> statement-breakpoint
CREATE INDEX `agent_session_status_idx` ON `agent_session` (`status`,`started_at`);--> statement-breakpoint
CREATE INDEX `agent_turn_created_idx` ON `agent_turn` (`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `assertion_unique` ON `assertion` (`claim_id`,`document_id`,`start`);--> statement-breakpoint
CREATE INDEX `assertion_claim_idx` ON `assertion` (`claim_id`);--> statement-breakpoint
CREATE INDEX `assertion_document_idx` ON `assertion` (`document_id`);--> statement-breakpoint
CREATE INDEX `assertion_actor_idx` ON `assertion` (`actor_entity_id`);--> statement-breakpoint
CREATE INDEX `assessment_claim_idx` ON `assessment` (`claim_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `change_created_idx` ON `change` (`created_at`);--> statement-breakpoint
CREATE INDEX `claim_event_idx` ON `claim` (`event_id`);--> statement-breakpoint
CREATE INDEX `claim_created_idx` ON `claim` (`created_at`);--> statement-breakpoint
CREATE INDEX `claim_relation_other_idx` ON `claim_relation` (`other_claim_id`);--> statement-breakpoint
CREATE INDEX `correction_subject_idx` ON `correction` (`subject_kind`,`subject_id`);--> statement-breakpoint
CREATE INDEX `correction_status_idx` ON `correction` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `entity_name_key_idx` ON `entity` (`name_key`);--> statement-breakpoint
CREATE INDEX `entity_created_idx` ON `entity` (`created_at`);--> statement-breakpoint
CREATE INDEX `entity_alias_entity_idx` ON `entity_alias` (`entity_id`);--> statement-breakpoint
CREATE INDEX `event_story_idx` ON `event` (`story_id`,`time_start`);--> statement-breakpoint
CREATE INDEX `event_time_idx` ON `event` (`time_start`);--> statement-breakpoint
CREATE INDEX `event_created_idx` ON `event` (`created_at`);--> statement-breakpoint
CREATE INDEX `event_scheduled_idx` ON `event` (`scheduled`,`time_start`);--> statement-breakpoint
CREATE INDEX `event_entity_entity_idx` ON `event_entity` (`entity_id`,`event_id`);--> statement-breakpoint
CREATE INDEX `event_link_to_idx` ON `event_link` (`to_event_id`);--> statement-breakpoint
CREATE INDEX `feed_entry_created_idx` ON `feed_entry` (`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `feed_entry_story_idx` ON `feed_entry` (`story_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `marker_status_idx` ON `marker` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `marker_subject_idx` ON `marker` (`subject_kind`,`subject_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `relation_unique` ON `relation` (`subject_id`,`type`,`object_id`);--> statement-breakpoint
CREATE INDEX `relation_object_idx` ON `relation` (`object_id`);--> statement-breakpoint
CREATE INDEX `relation_claim_claim_idx` ON `relation_claim` (`claim_id`);--> statement-breakpoint
CREATE INDEX `story_updated_idx` ON `story` (`updated_at`);--> statement-breakpoint
CREATE INDEX `story_dirty_idx` ON `story` (`dirty_since`);--> statement-breakpoint
CREATE INDEX `story_card_material_idx` ON `story_card` (`last_material_at`);--> statement-breakpoint
CREATE INDEX `story_link_to_idx` ON `story_link` (`to_story_id`);--> statement-breakpoint
CREATE INDEX `story_topic_topic_idx` ON `story_topic` (`topic_id`);
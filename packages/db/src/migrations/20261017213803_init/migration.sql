CREATE TABLE `invite` (
	`email` text PRIMARY KEY,
	`role` text DEFAULT 'reader' NOT NULL,
	`invited_by` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_invite_invited_by_user_id_fk` FOREIGN KEY (`invited_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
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
	`triage` text,
	`processed_at` integer,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_document_source_id_source_id_fk` FOREIGN KEY (`source_id`) REFERENCES `source`(`id`)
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
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `eval_result` (
	`run_id` text NOT NULL,
	`document_id` text NOT NULL,
	`metrics` text NOT NULL,
	`output` text,
	CONSTRAINT `eval_result_pk` PRIMARY KEY(`run_id`, `document_id`),
	CONSTRAINT `fk_eval_result_run_id_eval_run_id_fk` FOREIGN KEY (`run_id`) REFERENCES `eval_run`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_eval_result_document_id_document_id_fk` FOREIGN KEY (`document_id`) REFERENCES `document`(`id`)
);
--> statement-breakpoint
CREATE TABLE `eval_run` (
	`id` text PRIMARY KEY,
	`stage` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`config` text NOT NULL,
	`metrics` text,
	`error` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`finished_at` integer
);
--> statement-breakpoint
CREATE TABLE `gold_bundle` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`rationale` text NOT NULL,
	`mirror_of` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `gold_document` (
	`bundle_id` text NOT NULL,
	`document_id` text NOT NULL,
	`event_group` text NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `gold_document_pk` PRIMARY KEY(`bundle_id`, `document_id`),
	CONSTRAINT `fk_gold_document_bundle_id_gold_bundle_id_fk` FOREIGN KEY (`bundle_id`) REFERENCES `gold_bundle`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_gold_document_document_id_document_id_fk` FOREIGN KEY (`document_id`) REFERENCES `document`(`id`)
);
--> statement-breakpoint
CREATE TABLE `gold_label` (
	`document_id` text PRIMARY KEY,
	`draft` text NOT NULL,
	`corrected` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`updated_by` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_gold_label_document_id_document_id_fk` FOREIGN KEY (`document_id`) REFERENCES `document`(`id`),
	CONSTRAINT `fk_gold_label_updated_by_user_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `assertion` (
	`id` text PRIMARY KEY,
	`claim_id` text NOT NULL,
	`document_id` text NOT NULL,
	`source_id` text NOT NULL,
	`origin_group` text NOT NULL,
	`bloc` text NOT NULL,
	`actor_entity_id` text,
	`actor_label` text NOT NULL,
	`relay_chain` text NOT NULL,
	`stance` text NOT NULL,
	`span` text NOT NULL,
	`span_english` text,
	`span_language` text,
	`span_start` integer NOT NULL,
	`span_end` integer NOT NULL,
	`provenance` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_assertion_claim_id_claim_id_fk` FOREIGN KEY (`claim_id`) REFERENCES `claim`(`id`),
	CONSTRAINT `fk_assertion_document_id_document_id_fk` FOREIGN KEY (`document_id`) REFERENCES `document`(`id`),
	CONSTRAINT `fk_assertion_source_id_source_id_fk` FOREIGN KEY (`source_id`) REFERENCES `source`(`id`),
	CONSTRAINT `fk_assertion_actor_entity_id_entity_id_fk` FOREIGN KEY (`actor_entity_id`) REFERENCES `entity`(`id`)
);
--> statement-breakpoint
CREATE TABLE `assessment` (
	`id` text PRIMARY KEY,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`version` integer NOT NULL,
	`dimensions` text NOT NULL,
	`incentives` text NOT NULL,
	`rationale` text NOT NULL,
	`label` text NOT NULL,
	`rules_version` text NOT NULL,
	`model` text NOT NULL,
	`prompt_version` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `claim` (
	`id` text PRIMARY KEY,
	`event_id` text NOT NULL,
	`proposition` text NOT NULL,
	`modality` text NOT NULL,
	`high_impact` text,
	`durable` integer DEFAULT false NOT NULL,
	`trust_label` text,
	`label_changed_at` integer,
	`assertion_count` integer DEFAULT 0 NOT NULL,
	`origin_group_count` integer DEFAULT 0 NOT NULL,
	`superseded_by` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_claim_event_id_event_id_fk` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`)
);
--> statement-breakpoint
CREATE TABLE `claim_relation` (
	`claim_id` text NOT NULL,
	`other_claim_id` text NOT NULL,
	`kind` text NOT NULL,
	`rationale` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `claim_relation_pk` PRIMARY KEY(`claim_id`, `other_claim_id`, `kind`),
	CONSTRAINT `fk_claim_relation_claim_id_claim_id_fk` FOREIGN KEY (`claim_id`) REFERENCES `claim`(`id`),
	CONSTRAINT `fk_claim_relation_other_claim_id_claim_id_fk` FOREIGN KEY (`other_claim_id`) REFERENCES `claim`(`id`)
);
--> statement-breakpoint
CREATE TABLE `correction` (
	`id` text PRIMARY KEY,
	`kind` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`payload` text NOT NULL,
	`note` text,
	`author_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_correction_author_id_user_id_fk` FOREIGN KEY (`author_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `entity` (
	`id` text PRIMARY KEY,
	`type` text NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`qid` text UNIQUE,
	`description` text,
	`country` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `entity_alias` (
	`entity_id` text NOT NULL,
	`alias_key` text NOT NULL,
	`alias` text NOT NULL,
	`language` text,
	CONSTRAINT `entity_alias_pk` PRIMARY KEY(`alias_key`, `entity_id`),
	CONSTRAINT `fk_entity_alias_entity_id_entity_id_fk` FOREIGN KEY (`entity_id`) REFERENCES `entity`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `event` (
	`id` text PRIMARY KEY,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`type` text NOT NULL,
	`family` text NOT NULL,
	`place_name` text,
	`country` text,
	`region` text,
	`time_start` integer NOT NULL,
	`time_end` integer,
	`time_precision` text NOT NULL,
	`impact` text DEFAULT 'low' NOT NULL,
	`boundary_confidence` text DEFAULT 'medium' NOT NULL,
	`understanding` text,
	`trust_summary` text,
	`document_count` integer DEFAULT 0 NOT NULL,
	`origin_group_count` integer DEFAULT 0 NOT NULL,
	`merged_into` text,
	`last_material_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `event_document` (
	`event_id` text NOT NULL,
	`document_id` text NOT NULL,
	`occurrence_key` text NOT NULL,
	`match_confidence` text NOT NULL,
	`integrated_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `event_document_pk` PRIMARY KEY(`event_id`, `document_id`, `occurrence_key`),
	CONSTRAINT `fk_event_document_event_id_event_id_fk` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_event_document_document_id_document_id_fk` FOREIGN KEY (`document_id`) REFERENCES `document`(`id`)
);
--> statement-breakpoint
CREATE TABLE `event_entity` (
	`event_id` text NOT NULL,
	`entity_id` text NOT NULL,
	`role` text NOT NULL,
	CONSTRAINT `event_entity_pk` PRIMARY KEY(`event_id`, `entity_id`, `role`),
	CONSTRAINT `fk_event_entity_event_id_event_id_fk` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_event_entity_entity_id_entity_id_fk` FOREIGN KEY (`entity_id`) REFERENCES `entity`(`id`)
);
--> statement-breakpoint
CREATE TABLE `event_link` (
	`id` text PRIMARY KEY,
	`from_event_id` text NOT NULL,
	`to_event_id` text NOT NULL,
	`type` text NOT NULL,
	`rationale` text NOT NULL,
	`confidence` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_event_link_from_event_id_event_id_fk` FOREIGN KEY (`from_event_id`) REFERENCES `event`(`id`),
	CONSTRAINT `fk_event_link_to_event_id_event_id_fk` FOREIGN KEY (`to_event_id`) REFERENCES `event`(`id`)
);
--> statement-breakpoint
CREATE TABLE `event_topic` (
	`event_id` text NOT NULL,
	`topic_id` text NOT NULL,
	CONSTRAINT `event_topic_pk` PRIMARY KEY(`event_id`, `topic_id`),
	CONSTRAINT `fk_event_topic_event_id_event_id_fk` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_event_topic_topic_id_topic_id_fk` FOREIGN KEY (`topic_id`) REFERENCES `topic`(`id`)
);
--> statement-breakpoint
CREATE TABLE `event_update` (
	`id` text PRIMARY KEY,
	`event_id` text NOT NULL,
	`kind` text NOT NULL,
	`material` integer NOT NULL,
	`headline` text NOT NULL,
	`detail` text,
	`claim_ids` text,
	`document_ids` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_event_update_event_id_event_id_fk` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`)
);
--> statement-breakpoint
CREATE TABLE `extraction` (
	`document_id` text PRIMARY KEY,
	`prompt_version` text NOT NULL,
	`model` text NOT NULL,
	`output` text NOT NULL,
	`spans_total` integer NOT NULL,
	`spans_dropped` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_extraction_document_id_document_id_fk` FOREIGN KEY (`document_id`) REFERENCES `document`(`id`)
);
--> statement-breakpoint
CREATE TABLE `integration_receipt` (
	`id` text PRIMARY KEY,
	`event_id` text NOT NULL,
	`document_ids` text NOT NULL,
	`plan` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `llm_call` (
	`id` text PRIMARY KEY,
	`stage` text NOT NULL,
	`model` text NOT NULL,
	`prompt_version` text NOT NULL,
	`input_hash` text NOT NULL,
	`ref_id` text,
	`input_tokens` integer NOT NULL,
	`output_tokens` integer NOT NULL,
	`cache_read_tokens` integer DEFAULT 0 NOT NULL,
	`cost_usd` real NOT NULL,
	`latency_ms` integer NOT NULL,
	`stop_reason` text,
	`error` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `mention` (
	`id` text PRIMARY KEY,
	`document_id` text NOT NULL,
	`entity_id` text,
	`surface` text NOT NULL,
	`type` text NOT NULL,
	`confidence` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_mention_document_id_document_id_fk` FOREIGN KEY (`document_id`) REFERENCES `document`(`id`),
	CONSTRAINT `fk_mention_entity_id_entity_id_fk` FOREIGN KEY (`entity_id`) REFERENCES `entity`(`id`)
);
--> statement-breakpoint
CREATE TABLE `thesis` (
	`id` text PRIMARY KEY,
	`proposition` text NOT NULL,
	`trust_label` text,
	`label_changed_at` integer,
	`claim_count` integer DEFAULT 0 NOT NULL,
	`last_evidence_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `thesis_claim` (
	`thesis_id` text NOT NULL,
	`claim_id` text NOT NULL,
	`relation` text NOT NULL,
	`rationale` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `thesis_claim_pk` PRIMARY KEY(`thesis_id`, `claim_id`),
	CONSTRAINT `fk_thesis_claim_thesis_id_thesis_id_fk` FOREIGN KEY (`thesis_id`) REFERENCES `thesis`(`id`),
	CONSTRAINT `fk_thesis_claim_claim_id_claim_id_fk` FOREIGN KEY (`claim_id`) REFERENCES `claim`(`id`)
);
--> statement-breakpoint
CREATE TABLE `topic` (
	`id` text PRIMARY KEY,
	`slug` text NOT NULL UNIQUE,
	`name` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `uncertainty_marker` (
	`id` text PRIMARY KEY,
	`kind` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`message` text NOT NULL,
	`detail` text,
	`status` text DEFAULT 'open' NOT NULL,
	`correction_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`resolved_at` integer
);
--> statement-breakpoint
CREATE TABLE `wikidata_cache` (
	`query` text PRIMARY KEY,
	`response` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `account_userId_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE INDEX `session_userId_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);--> statement-breakpoint
CREATE INDEX `document_source_idx` ON `document` (`source_id`,`discovered_at`);--> statement-breakpoint
CREATE INDEX `document_status_idx` ON `document` (`status`,`discovered_at`);--> statement-breakpoint
CREATE INDEX `ingest_run_source_idx` ON `ingest_run` (`source_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `gold_document_document_idx` ON `gold_document` (`document_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `assertion_unique` ON `assertion` (`claim_id`,`document_id`,`span_start`);--> statement-breakpoint
CREATE INDEX `assertion_document_idx` ON `assertion` (`document_id`);--> statement-breakpoint
CREATE INDEX `assertion_actor_idx` ON `assertion` (`actor_entity_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `assessment_version` ON `assessment` (`target_type`,`target_id`,`version`);--> statement-breakpoint
CREATE INDEX `claim_event_idx` ON `claim` (`event_id`);--> statement-breakpoint
CREATE INDEX `claim_label_idx` ON `claim` (`trust_label`,`updated_at`);--> statement-breakpoint
CREATE INDEX `claim_relation_other_idx` ON `claim_relation` (`other_claim_id`);--> statement-breakpoint
CREATE INDEX `correction_target_idx` ON `correction` (`target_type`,`target_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `entity_type_name_key` ON `entity` (`type`,`name_key`);--> statement-breakpoint
CREATE INDEX `entity_alias_entity_idx` ON `entity_alias` (`entity_id`);--> statement-breakpoint
CREATE INDEX `event_time_idx` ON `event` (`time_start`);--> statement-breakpoint
CREATE INDEX `event_family_time_idx` ON `event` (`family`,`time_start`);--> statement-breakpoint
CREATE INDEX `event_country_time_idx` ON `event` (`country`,`time_start`);--> statement-breakpoint
CREATE INDEX `event_created_idx` ON `event` (`created_at`);--> statement-breakpoint
CREATE INDEX `event_material_idx` ON `event` (`last_material_at`);--> statement-breakpoint
CREATE INDEX `event_document_document_idx` ON `event_document` (`document_id`);--> statement-breakpoint
CREATE INDEX `event_entity_entity_idx` ON `event_entity` (`entity_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `event_link_unique` ON `event_link` (`from_event_id`,`to_event_id`,`type`);--> statement-breakpoint
CREATE INDEX `event_link_to_idx` ON `event_link` (`to_event_id`);--> statement-breakpoint
CREATE INDEX `event_topic_topic_idx` ON `event_topic` (`topic_id`);--> statement-breakpoint
CREATE INDEX `event_update_stream_idx` ON `event_update` (`material`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `event_update_event_idx` ON `event_update` (`event_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `llm_call_stage_idx` ON `llm_call` (`created_at`,`stage`);--> statement-breakpoint
CREATE INDEX `mention_document_idx` ON `mention` (`document_id`);--> statement-breakpoint
CREATE INDEX `mention_entity_idx` ON `mention` (`entity_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `thesis_evidence_idx` ON `thesis` (`last_evidence_at`);--> statement-breakpoint
CREATE INDEX `thesis_claim_claim_idx` ON `thesis_claim` (`claim_id`);--> statement-breakpoint
CREATE INDEX `marker_status_idx` ON `uncertainty_marker` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `marker_target_idx` ON `uncertainty_marker` (`target_type`,`target_id`);
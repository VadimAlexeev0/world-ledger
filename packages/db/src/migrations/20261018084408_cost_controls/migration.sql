ALTER TABLE `assessment` ADD `basis_key` text;--> statement-breakpoint
ALTER TABLE `llm_call` ADD `cache_write_tokens` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `llm_call` ADD `effort` text;--> statement-breakpoint
ALTER TABLE `llm_call` ADD `output_chars` integer DEFAULT 0 NOT NULL;
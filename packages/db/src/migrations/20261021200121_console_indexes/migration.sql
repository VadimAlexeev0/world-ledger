CREATE INDEX `document_discovered_idx` ON `document` (`discovered_at`);--> statement-breakpoint
CREATE INDEX `document_processed_idx` ON `document` (`processed_at`);--> statement-breakpoint
CREATE INDEX `ingest_run_finished_idx` ON `ingest_run` (`finished_at`);
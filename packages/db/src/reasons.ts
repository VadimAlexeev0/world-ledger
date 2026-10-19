// Why a document was skipped, where the pipeline writes it and the console reads it.

// What a source already lists when it is first read is recorded, not captured (§6.9).
export const BASELINE_REASON = "Listed before the source was first read";

// A fetched document left unprocessed for a day once live processing is on (§6.8).
export const EXPIRED_REASON = "backlog_expired";

export const TRIAGE_REASON_PREFIX = "triage:";

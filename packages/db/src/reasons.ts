// Why a document was skipped, where the pipeline writes it and the console reads it.

// What a source already lists when it is first read is recorded, not captured (sources.md §3).
export const BASELINE_REASON = "Listed before the source was first read";

// A fetched document left unprocessed for a day once live processing is on.
export const EXPIRED_REASON = "backlog_expired";

// A re-issued story's earlier version, unread when a later one was captured (sources.md §6).
export const SUPERSEDED_REASON = "A later version of this story was captured";

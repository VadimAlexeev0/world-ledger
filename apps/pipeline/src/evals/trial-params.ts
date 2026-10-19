// Trial workflow parameters, kept free of Env and workers imports so infra can type the binding.

export interface TrialVariant {
  name: string;
  effort?: "low" | "medium" | "high";
  // assess: claims per call (default 8).
  batch?: number;
  // fetch: how the probe reaches the URL, and whether it is a feed rather than an article.
  mode?: "direct" | "browser";
  feed?: boolean;
  // fetch: keep the page's HTML instead of extracting it, to see why extraction misses text.
  raw?: boolean;
}

export interface TrialParams {
  name: string;
  kind: "triage" | "extract" | "place" | "assess" | "narrate" | "fetch";
  // Document IDs for triage, extract and place, event IDs for assess and narrate, URLs for fetch.
  ids: string[];
  variants: TrialVariant[];
  // The ledger version whose records and models the trial uses; absent for the primary.
  ledger?: string;
}

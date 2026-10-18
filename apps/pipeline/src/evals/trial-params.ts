// Trial workflow parameters, kept free of Env and workers imports so infra can type the binding.

export interface TrialVariant {
  name: string;
  effort?: "low" | "medium" | "high";
  // extract: "previous" runs the frozen extract-1 prompt.
  prompt?: "previous";
  // assess: claims per call (default 8).
  batch?: number;
}

export interface TrialParams {
  name: string;
  kind: "extract" | "assess";
  // Document IDs for extract, event IDs for assess.
  ids: string[];
  variants: TrialVariant[];
}

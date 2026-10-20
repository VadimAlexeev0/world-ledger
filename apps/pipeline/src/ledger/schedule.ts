import { impacts } from "@world-ledger/ledger/vocabulary";
import type { Impact } from "@world-ledger/ledger/vocabulary";
import type { FilingReceipt } from "@world-ledger/store/filing/types";

// When an editor should look at what a write touched (ARCHITECTURE.md §4): a story gets its editor
// once it has been quiet for three minutes, or thirty seconds when the news is high impact; an
// entity follows the same pattern on a slower clock. Pure, so the Durable Object only stores rows.

export type DirtyKind = "story" | "entity";

export interface DirtyRow {
  kind: DirtyKind;
  id: string;
  // When it first went dirty since its last editor, and when it was last touched.
  since: number;
  last: number;
  impact: Impact;
}

export interface DirtyMark {
  kind: DirtyKind;
  id: string;
  impact: Impact;
}

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
export const STORY_QUIET_MS = 3 * MINUTE_MS;
export const STORY_QUIET_HIGH_MS = 30 * SECOND_MS;
export const ENTITY_QUIET_MS = 15 * MINUTE_MS;

const HIGH: ReadonlySet<Impact> = new Set(["high", "critical"]);

export const higherImpact = (a: Impact | undefined, b: Impact): Impact =>
  a && impacts.indexOf(a) >= impacts.indexOf(b) ? a : b;

/** How long a subject must go untouched before its editor starts. */
export const quietMs = (row: Pick<DirtyRow, "kind" | "impact">): number => {
  if (row.kind === "entity") {
    return ENTITY_QUIET_MS;
  }
  return HIGH.has(row.impact) ? STORY_QUIET_HIGH_MS : STORY_QUIET_MS;
};

/** What a filing touched that an editor will want to see: its stories, with their impact, and its entities. */
export const marksOf = (receipt: FilingReceipt): DirtyMark[] => [
  ...(receipt.touched.story ?? []).map((id) => ({
    kind: "story" as const,
    id,
    impact: receipt.impact[id] ?? "low",
  })),
  ...(receipt.touched.entity ?? []).map((id) => ({
    kind: "entity" as const,
    id,
    impact: "low" as const,
  })),
];

/** A subject touched again: still dirty since it first was, touched now, at the higher impact. */
export const markDirty = (
  existing: DirtyRow | undefined,
  mark: DirtyMark,
  now: number
): DirtyRow => ({
  kind: mark.kind,
  id: mark.id,
  since: existing?.since ?? now,
  last: now,
  impact: higherImpact(existing?.impact, mark.impact),
});

export const dueAt = (row: DirtyRow): number => row.last + quietMs(row);

/** The rows quiet long enough for an editor, and when the alarm should next ring for the rest. */
export const quietRows = (
  rows: DirtyRow[],
  now: number
): { due: DirtyRow[]; next: number | null } => {
  const due = rows.filter((row) => dueAt(row) <= now);
  const waiting = rows.filter((row) => dueAt(row) > now).map(dueAt);
  return { due, next: waiting.length > 0 ? Math.min(...waiting) : null };
};

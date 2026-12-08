import type { ReaderResult } from "@world-ledger/agents/reader/checks";
import type { CandidateEvent } from "@world-ledger/agents/reader/ports";
import { splitName } from "@world-ledger/domain/entity-names";
import type { Impact, SubjectKind } from "@world-ledger/domain/vocabulary";

// A reader's filing as the Ledger writer takes it, and what the writer gives back.

export interface Filing {
  sessionId: string;
  doc: { id: string; sourceId: string; language: string | null };
  result: ReaderResult;
}

export interface FileOptions {
  // The ledger clock up to which the session has seen what was filed while it worked (after a
  // freshness conflict); events filed up to it no longer conflict. A clock at or past the
  // ledger's skips the check.
  acknowledgedClock?: number;
  now?: Date;
}

export type Touched = Partial<Record<SubjectKind, string[]>>;

export interface FilingReceipt {
  // The ledger clock of this write.
  seq: number;
  // The ledger ID each key of the filing became: e1, o1, c1, and r0 for the first relation.
  ids: Record<string, string>;
  touched: Touched;
  // The impact this filing brought each story it touched, by story ID.
  impact: Record<string, Impact>;
  // A replayed call: the receipt of the first.
  replayed: boolean;
  // What the writer did that the filing did not say, such as dropping a rival that is gone.
  notes: string[];
}

export interface FilingConflict {
  // Events filed after the session read its candidates that may be its occurrences, by key.
  byOccurrence: Record<string, CandidateEvent[]>;
  // The ledger clock they were read at: acknowledge it when filing again.
  clock: number;
}

export type FileOutcome =
  | { receipt: FilingReceipt }
  | { conflict: FilingConflict }
  // References that no longer hold, such as an event deleted since the session saw it: why, and
  // the ledger IDs that are gone.
  | { invalid: string[]; gone: string[] };

/** The name an entity is filed under: "Houthis (Ansar Allah)" is filed as Houthis. */
export const filedName = (name: string): string => splitName(name).name;

import type {
  ResolvedMerge,
  ResolvedMove,
  ResolvedRegroup,
  ResolvedRelink,
} from "@world-ledger/domain/contracts/check-judge";
import type { WriteResult } from "@world-ledger/domain/contracts/check-write";
import type { Assessment } from "@world-ledger/domain/contracts/settle-judge";
import type { TrustLabel } from "@world-ledger/domain/vocabulary";

import type { Touched } from "../filing/types";

// A story editor's result as the Ledger writer takes it (`Ledger.edit`), and what it gives back.

export interface StoryEdit {
  sessionId: string;
  storyId: string;
  // The edition's revision: the Workflow instance is keyed by story and revision.
  revision: number;
  // The ledger clock the session loaded the story at.
  clock: number;
  // Judged claims with the labels rules gave them, and relations whose label follows.
  assessments: Assessment[];
  relations: { relationId: string; label: TrustLabel }[];
  relinks: ResolvedRelink[];
  merges: ResolvedMerge[];
  moves: ResolvedMove[];
  // Events of this story that follow another situation, moved out (owner, 9 Dec 2026).
  regroups?: ResolvedRegroup[];
  write: WriteResult;
  // Why the self-check changed the edition, if it did.
  revised: string | null;
}

export interface EditReceipt {
  seq: number;
  revision: number;
  touched: Touched;
  // A replayed call: the receipt of the first.
  replayed: boolean;
  // What the writer did that the edit did not say, such as leaving out a claim deleted since.
  notes: string[];
}

export type EditOutcome =
  | { receipt: EditReceipt }
  // The story is gone (merged or deleted since the session loaded it): nothing was written.
  | { invalid: string[] };

export const editKey = (storyId: string, revision: number): string =>
  `edit:${storyId}:${revision}`;

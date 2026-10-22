import type { Database } from "@world-ledger/db";
import { ownerCase } from "@world-ledger/db/schema/cases";
import { and, eq, gt, inArray, isNull } from "drizzle-orm";

// "Redo with my note" (LEARNING-PLAN.md §4): the owner's reason on a redo case is the editor's
// instruction. The editor's session reads the notes still waiting for its subject and, once it
// ends, writes on each case what came of it, so the case shows the run beside the note.

// A note older than this is not carried into a run: its redo never started.
const NOTE_FRESH_MS = 6 * 60 * 60 * 1000;

export interface RedoNote {
  caseId: string;
  note: string;
}

/** The notes waiting for a story's or an entity's next editor. */
export const pendingNotes = async (
  db: Database,
  kind: "story" | "entity",
  id: string,
  now = Date.now()
): Promise<RedoNote[]> => {
  const rows = await db
    .select({ caseId: ownerCase.id, note: ownerCase.reason })
    .from(ownerCase)
    .where(
      and(
        eq(ownerCase.subjectKind, kind),
        eq(ownerCase.subjectId, id),
        eq(ownerCase.action, "redo"),
        isNull(ownerCase.after),
        gt(ownerCase.createdAt, new Date(now - NOTE_FRESH_MS))
      )
    )
    .orderBy(ownerCase.createdAt);
  return rows;
};

export interface RedoResult {
  sessionId: string;
  status: string;
  outcome: string;
  // The edition before and after, where the run wrote one.
  revisionBefore: number | null;
  revisionAfter: number | null;
}

/** What came of the notes' run, on their cases. */
export const settleNotes = async (
  db: Database,
  caseIds: readonly string[],
  result: RedoResult
) => {
  if (caseIds.length === 0) {
    return;
  }
  await db
    .update(ownerCase)
    .set({ after: result })
    .where(inArray(ownerCase.id, [...caseIds]));
};

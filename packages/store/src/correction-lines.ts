import type { Database } from "@world-ledger/db";
import { feedEntry } from "@world-ledger/db/schema/ledger";
import { newId } from "@world-ledger/domain/ids";
import { sql } from "drizzle-orm";

import type { Statement } from "./statements";

// The feed's correction lines (DESIGN.md §3, "Corrections are visible"; WRITING.md, feed
// headlines): a correction a reader should know of gets its own line in the story's moment. Each
// writer keeps the line's ID on its correction row, so an undo takes the line away with it: an
// undone correction never stood.

export interface CorrectionLine {
  storyId: string;
  // What changed, in the reader's terms, within the feed's 80 characters.
  headline: string;
  claimIds?: string[];
  // The auditor's session, when the auditor made it.
  sessionId?: string | null;
}

/** A correction line, and its ID to keep on the correction. */
export const correctionLine = (
  db: Database,
  line: CorrectionLine
): { id: string; statement: Statement } => {
  const id = newId("up");
  return {
    id,
    statement: db.insert(feedEntry).values({
      id,
      storyId: line.storyId,
      // A story-level line: a withdrawn event is no longer there to point at.
      eventId: null,
      kind: "correction",
      headline: line.headline,
      claimIds: line.claimIds ?? [],
      impact: "low",
      sessionId: line.sessionId ?? null,
    }) as Statement,
  };
};

/** Takes an undone correction's line out of the feed. */
export const withdrawLine = (db: Database, id: string): Statement =>
  db.run(
    sql`update feed_entry set visibility = 'hidden' where id = ${id}`
  ) as Statement;

/** "Withdrawn: " and the event's headline, for an event hidden or deleted. */
export const withdrawnEventHeadline = async (
  db: Database,
  eventId: string
): Promise<{ storyId: string; headline: string } | null> => {
  const row = await db.get<{ storyId: string; headline: string }>(sql`
    select story_id as storyId, headline from event where id = ${eventId}`);
  return row
    ? { storyId: row.storyId, headline: `Withdrawn: ${row.headline}` }
    : null;
};

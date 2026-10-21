import type { Database } from "@world-ledger/db";
import { story } from "@world-ledger/db/schema/ledger";
import { holdReadNow } from "@world-ledger/db/settings";
import { and, inArray, isNull } from "drizzle-orm";

import { EUROPE } from "../placement";
import { ownerReadGate } from "../reader/gate";

// The owner's "Edit again" (owner, 21 Oct 2026): a story's editor runs now, through the Ledger
// writer and the EditStory Workflow, as after a filing, so a new prompt or a correction can be tried
// on the production ledger with the switch off. Within the day's budget; the editors that follow it
// (entities) run for a few hours, as after "Read now".

export const MAX_EDIT_AGAIN = 30;

export type EditAgainOutcome =
  | { started: string[]; waiting: string[] }
  | { refused: string };

export const editAgain = async (
  env: Env,
  db: Database,
  storyIds: readonly string[]
): Promise<EditAgainOutcome> => {
  const gate = await ownerReadGate(env, db);
  if (!gate.open) {
    return { refused: `Not started: ${gate.reason}` };
  }
  const rows = await db
    .select({ id: story.id })
    .from(story)
    .where(
      and(
        inArray(story.id, storyIds.slice(0, MAX_EDIT_AGAIN)),
        isNull(story.mergedInto)
      )
    );
  if (rows.length === 0) {
    return { refused: "None of these stories is in the ledger" };
  }
  await holdReadNow(db);
  return env.LEDGER.getByName("global", EUROPE).reedit(rows.map((r) => r.id));
};

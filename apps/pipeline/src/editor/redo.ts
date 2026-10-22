import type { Database } from "@world-ledger/db";
import { entity } from "@world-ledger/db/schema/ledger";
import { holdReadNow } from "@world-ledger/db/settings";
import { and, eq, isNull } from "drizzle-orm";

import { EUROPE } from "../placement";
import { ownerReadGate } from "../reader/gate";
import { editAgain } from "./again";

// "Redo with my note" (LEARNING-PLAN.md §4): a story's or an entity's editor runs again now, and
// reads the owner's note from the redo's case as it opens (store/cases/redo.ts). Within the day's
// budget, as "Edit again" is.

export type RedoOutcome =
  | { started: boolean; waiting: boolean }
  | { refused: string };

export const redo = async (
  env: Env,
  db: Database,
  subject: { kind: "story" | "entity"; id: string }
): Promise<RedoOutcome> => {
  if (subject.kind === "story") {
    const outcome = await editAgain(env, db, [subject.id]);
    return "refused" in outcome
      ? outcome
      : {
          started: outcome.started.includes(subject.id),
          waiting: outcome.waiting.includes(subject.id),
        };
  }
  const gate = await ownerReadGate(env, db);
  if (!gate.open) {
    return { refused: `Not started: ${gate.reason}` };
  }
  const [row] = await db
    .select({ id: entity.id })
    .from(entity)
    .where(and(eq(entity.id, subject.id), isNull(entity.mergedInto)));
  if (!row) {
    return { refused: "This entity is not in the ledger" };
  }
  await holdReadNow(db);
  const { started } = await env.LEDGER.getByName("global", EUROPE).reeditEntity(
    subject.id
  );
  return { started, waiting: !started };
};

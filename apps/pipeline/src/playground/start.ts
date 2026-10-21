import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import { document } from "@world-ledger/db/schema/ingest";
import { entity, story } from "@world-ledger/db/schema/ledger";
import { MAX_COLUMNS } from "@world-ledger/store/playground/config";
import { createRun } from "@world-ledger/store/playground/records";
import type {
  NewRun,
  PlaygroundSubject,
} from "@world-ledger/store/playground/records";
import { eq } from "drizzle-orm";

// Starting a playground run (PLAYGROUND-PLAN.md §3): the subject checked, the run and its columns
// recorded, and its Workflow started. Called from the owner request now, and from the console later.

/**
 * Why a subject cannot be run, or null. A document must be one production has not read: filing is
 * once per document, so the scratch ledger would hand back production's first reading.
 */
const refusal = async (
  db: Database,
  subject: PlaygroundSubject
): Promise<string | null> => {
  if (subject.kind === "document") {
    const [row] = await db
      .select({ status: document.status, bodyKey: document.bodyKey })
      .from(document)
      .where(eq(document.id, subject.id));
    if (!row) {
      return "No such document";
    }
    if (row.status !== "fetched" || !row.bodyKey) {
      return `The document is ${row.status}: the playground reads documents production has not read`;
    }
    return null;
  }
  const [row] =
    subject.kind === "story"
      ? await db
          .select({ merged: story.mergedInto })
          .from(story)
          .where(eq(story.id, subject.id))
      : await db
          .select({ merged: entity.mergedInto })
          .from(entity)
          .where(eq(entity.id, subject.id));
  if (!row) {
    return `No such ${subject.kind}`;
  }
  return row.merged
    ? `The ${subject.kind} was merged into ${row.merged}`
    : null;
};

/** Records a run and starts it; refused when its subject cannot be run or it has no columns. */
export const startPlayground = async (
  env: Env,
  run: NewRun
): Promise<{ runId: string; columns: string[] } | { refused: string }> => {
  const db = createDb(env);
  if (run.columns.length === 0 || run.columns.length > MAX_COLUMNS) {
    return { refused: `A run has 1 to ${MAX_COLUMNS} columns` };
  }
  const why = await refusal(db, run.subject);
  if (why) {
    return { refused: why };
  }
  const { runId, columns } = await createRun(db, run);
  await env.PLAYGROUND_RUN.create({ id: runId, params: { runId } });
  return { runId, columns: columns.map((c) => c.id) };
};

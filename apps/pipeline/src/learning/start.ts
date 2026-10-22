import { createDb } from "@world-ledger/db";
import { teacherRun } from "@world-ledger/db/schema/cases";
import { selfStartReason } from "@world-ledger/store/learning/regulate";
import {
  createTeacherRun,
  unreadCounts,
} from "@world-ledger/store/learning/teacher";
import { inArray } from "drizzle-orm";

import { readingGate } from "../reader/gate";

// Starting the teacher (LEARNING-PLAN.md §6.2): by the owner from the Learning tab, or by the
// learning loop when enough cases wait (§8). One at a time: a run that has not ended refuses
// another, so two never propose on the same live revision.

export const startTeacher = async (
  env: Env,
  start: { startedBy: string; reason: string | null; trial?: boolean }
): Promise<{ runId: string } | { refused: string }> => {
  const db = createDb(env);
  const [open] = await db
    .select({ id: teacherRun.id })
    .from(teacherRun)
    .where(inArray(teacherRun.status, ["running", "replaying"]))
    .limit(1);
  if (open) {
    return { refused: `The teacher is still at work (${open.id})` };
  }
  const counts = await unreadCounts(db, start.trial ?? false);
  if (Object.values(counts).every((n) => !n)) {
    return { refused: "No case waits for the teacher" };
  }
  const runId = await createTeacherRun(db, start);
  await env.TEACHER_RUN.create({ id: runId, params: { runId } });
  return { runId };
};

/**
 * The learning loop's own start (LEARNING-PLAN.md §8), each cron tick: only while processing is
 * on and the day's budget lasts, so with the switch off the teacher runs only when asked.
 */
export const learningTick = async (env: Env) => {
  const db = createDb(env);
  const gate = await readingGate(env, db);
  if (!gate.open) {
    return null;
  }
  const reason = await selfStartReason(db);
  return reason ? startTeacher(env, { startedBy: "self", reason }) : null;
};

import type { Database } from "@world-ledger/db";
import { ownerCase, teacherRun } from "@world-ledger/db/schema/cases";
import type { CodeProposal } from "@world-ledger/db/schema/cases";
import { promptRevision } from "@world-ledger/db/schema/prompts";
import { newId } from "@world-ledger/ledger/ids";
import { and, desc, eq, inArray, isNull, notInArray } from "drizzle-orm";

import { NOT_PRECEDENTS } from "../cases/precedents";
import type { PlaygroundAgent } from "../playground/config";

// The teacher's records (LEARNING-PLAN.md §6.2): its runs, the cases it has not read yet, and the
// evidence its replays leave on the revisions it proposed.

// The most cases one run reads for one agent, newest first.
export const MAX_TEACHER_CASES = 30;

export const CASE_AGENT: Record<PlaygroundAgent, string> = {
  reader: "reader",
  storyEditor: "story_editor",
  entityEditor: "entity_editor",
};

export type TeacherRunPatch = Partial<
  Pick<
    typeof teacherRun.$inferInsert,
    | "status"
    | "cases"
    | "lessons"
    | "replays"
    | "codeProposals"
    | "summary"
    | "costUsd"
    | "error"
    | "endedAt"
  >
>;

export const createTeacherRun = async (
  db: Database,
  run: { startedBy: string; reason: string | null; trial?: boolean }
): Promise<string> => {
  const id = newId("tch");
  await db.insert(teacherRun).values({
    id,
    status: "running",
    startedBy: run.startedBy,
    reason: run.reason,
    trial: run.trial ?? false,
  });
  return id;
};

export const teacherRunById = async (db: Database, id: string) => {
  const [row] = await db.select().from(teacherRun).where(eq(teacherRun.id, id));
  return row ?? null;
};

export const updateTeacherRun = (
  db: Database,
  id: string,
  patch: TeacherRunPatch
) => db.update(teacherRun).set(patch).where(eq(teacherRun.id, id));

export type TeachableCase = typeof ownerCase.$inferSelect;

/** The cases about one agent's work no teacher has read, newest first; a trial's, for a trial. */
export const unreadCases = (
  db: Database,
  agent: PlaygroundAgent,
  trial = false
) =>
  db
    .select()
    .from(ownerCase)
    .where(
      and(
        eq(ownerCase.agent, CASE_AGENT[agent]),
        eq(ownerCase.status, trial ? "trial" : "done"),
        isNull(ownerCase.seenBy),
        notInArray(ownerCase.action, [...NOT_PRECEDENTS])
      )
    )
    .orderBy(desc(ownerCase.createdAt))
    .limit(MAX_TEACHER_CASES);

/** How many cases wait for the teacher, per agent: the learning loop's trigger (§8). */
export const unreadCounts = async (db: Database, trial = false) => {
  const counts: Partial<Record<PlaygroundAgent, number>> = {};
  for (const agent of Object.keys(CASE_AGENT) as PlaygroundAgent[]) {
    // oxlint-disable-next-line no-await-in-loop -- three small counts
    const rows = await unreadCases(db, agent, trial);
    counts[agent] = rows.length;
  }
  return counts;
};

export const markSeen = async (
  db: Database,
  caseIds: readonly string[],
  runId: string
) => {
  if (caseIds.length > 0) {
    await db
      .update(ownerCase)
      .set({ seenBy: runId })
      .where(inArray(ownerCase.id, [...caseIds]));
  }
};

export const caseById = async (db: Database, id: string) => {
  const [row] = await db.select().from(ownerCase).where(eq(ownerCase.id, id));
  return row ?? null;
};

/** The replay's verdict on one run of a lesson's replay. */
export interface ReplayEvidence {
  runId: string;
  caseId: string | null;
  faultInLive: boolean | null;
  faultInCandidate: boolean | null;
  worse: boolean;
  reasons: string;
  costUsd: number;
}

/** What a revision's replay found, kept on it for the owner's decision. */
export interface LessonEvidence {
  teacherRunId: string;
  runs: ReplayEvidence[];
  // Cases whose fault the live prompt repeated and the candidate did not, of those judged.
  fixed: number;
  judged: number;
  controlsWorse: number;
  controls: number;
  grown: string[];
}

export const setEvidence = (
  db: Database,
  revisionId: string,
  evidence: LessonEvidence
) =>
  db
    .update(promptRevision)
    .set({ evidence })
    .where(eq(promptRevision.id, revisionId));

/** The run's code proposals, beside the others. */
export const withCode = (
  current: CodeProposal[],
  agent: PlaygroundAgent,
  code: { title: string; detail: string; cases: string[] }[]
): CodeProposal[] => [
  ...current,
  ...code.map((c) => ({ agent: CASE_AGENT[agent], ...c })),
];

/** The lessons already live in an agent's prompt, newest first: what the teacher builds on. */
export const liveLessons = (db: Database, agent: PlaygroundAgent) =>
  db
    .select({
      id: promptRevision.id,
      n: promptRevision.n,
      title: promptRevision.title,
      status: promptRevision.status,
      liveAt: promptRevision.liveAt,
    })
    .from(promptRevision)
    .where(
      and(
        eq(promptRevision.agent, agent),
        eq(promptRevision.kind, "lesson"),
        inArray(promptRevision.status, ["live", "retired"])
      )
    )
    .orderBy(desc(promptRevision.n))
    .limit(8);

/** A lesson made live: each case it rests on records the revision it went into. */
export const foldCases = async (db: Database, revisionId: string) => {
  const [revision] = await db
    .select({ kind: promptRevision.kind, cases: promptRevision.cases })
    .from(promptRevision)
    .where(eq(promptRevision.id, revisionId));
  if (revision?.kind !== "lesson" || revision.cases.length === 0) {
    return 0;
  }
  await db
    .update(ownerCase)
    .set({ lessonRevision: revisionId })
    .where(inArray(ownerCase.id, revision.cases));
  return revision.cases.length;
};

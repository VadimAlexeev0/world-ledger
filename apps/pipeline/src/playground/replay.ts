import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import { ownerCase } from "@world-ledger/db/schema/cases";
import { agentSession } from "@world-ledger/db/schema/ledger";
import { correctableKinds } from "@world-ledger/store/correct";
import type { CorrectableKind } from "@world-ledger/store/correct";
import type { PlaygroundAgent } from "@world-ledger/store/playground/config";
import type { PlaygroundSubject } from "@world-ledger/store/playground/records";
import {
  liveRevision,
  revisionToRun,
} from "@world-ledger/store/prompts/history";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";

import { startPlayground } from "./start";

// Replay (LEARNING-PLAN.md §6.2, §7): a candidate prompt revision run beside the live one, on its
// cases and on a control set of recent work nobody corrected. Each subject is a playground run of
// two columns that run only the agent under test: a reader's document rewound on the copy, an
// editor's record with the owner's correction undone first.

const SESSION_AGENT: Record<PlaygroundAgent, string> = {
  reader: "reader",
  storyEditor: "story_editor",
  entityEditor: "entity_editor",
};

const SUBJECT_KIND: Record<PlaygroundAgent, PlaygroundSubject["kind"]> = {
  reader: "document",
  storyEditor: "story",
  entityEditor: "entity",
};

// The owner's corrections an undo can take back on a copy.
const UNDOABLE = new Set([
  "hide",
  "delete",
  "rename",
  "rejudge",
  "rewrite",
  "retype",
  "fix_attribution",
]);

export const MAX_REPLAY_CASES = 6;
export const MAX_CONTROLS = 3;
// Controls come from this many of the agent's latest finished sessions.
const CONTROL_POOL = 200;

export interface ReplayRequest {
  agent: PlaygroundAgent;
  // The candidate revision, run beside the live one.
  revision: string;
  caseIds: string[];
  controls: number;
  startedBy: string;
}

export interface ReplayRun {
  runId: string;
  // Null for a control.
  caseId: string | null;
  subject: PlaygroundSubject;
}

interface CaseRow {
  id: string;
  action: string;
  subjectKind: string;
  subjectId: string;
  sessionId: string | null;
  storyId: string | null;
  entityIds: string[];
}

/** The record a case's agent works on: a reader's document, an editor's story or entity. */
const subjectOf = async (
  db: Database,
  agent: PlaygroundAgent,
  c: CaseRow
): Promise<PlaygroundSubject | null> => {
  if (agent === "reader") {
    if (!c.sessionId) {
      return null;
    }
    const [session] = await db
      .select({ kind: agentSession.subjectKind, id: agentSession.subjectId })
      .from(agentSession)
      .where(eq(agentSession.id, c.sessionId));
    return session?.kind === "document"
      ? { kind: "document", id: session.id }
      : null;
  }
  if (agent === "storyEditor") {
    return c.storyId ? { kind: "story", id: c.storyId } : null;
  }
  const entityId =
    c.subjectKind === "entity" ? c.subjectId : (c.entityIds[0] ?? null);
  return entityId ? { kind: "entity", id: entityId } : null;
};

/** What a column undoes first, for an editor's case its undo can take back. */
const revertOf = (
  agent: PlaygroundAgent,
  c: CaseRow
): { kind: CorrectableKind; id: string } | null => {
  const kind = correctableKinds.find((k) => k === c.subjectKind);
  return agent !== "reader" && kind && UNDOABLE.has(c.action)
    ? { kind, id: c.subjectId }
    : null;
};

/** Recent subjects of the agent's finished sessions that no case is about. */
const controlsOf = async (
  db: Database,
  agent: PlaygroundAgent,
  n: number,
  taken: Set<string>
): Promise<PlaygroundSubject[]> => {
  if (n <= 0) {
    return [];
  }
  // Sessions some case is about are left out in code: as a bound list they would outgrow D1's
  // hundred parameters once the cases do.
  const [corrected, sessions] = await Promise.all([
    db
      .selectDistinct({ sessionId: ownerCase.sessionId })
      .from(ownerCase)
      .where(isNotNull(ownerCase.sessionId)),
    db
      .select({ session: agentSession.id, id: agentSession.subjectId })
      .from(agentSession)
      .where(
        and(
          eq(agentSession.agent, SESSION_AGENT[agent] as "reader"),
          eq(agentSession.status, "done")
        )
      )
      .orderBy(desc(agentSession.startedAt))
      .limit(CONTROL_POOL),
  ]);
  const caseSessions = new Set(corrected.map((c) => c.sessionId));
  const out: PlaygroundSubject[] = [];
  for (const s of sessions) {
    if (out.length < n && !taken.has(s.id) && !caseSessions.has(s.session)) {
      taken.add(s.id);
      out.push({ kind: SUBJECT_KIND[agent], id: s.id });
    }
  }
  return out;
};

/** Starts the replay's runs; refused when the revision or the cases cannot be replayed. */
export const startReplay = async (
  env: Env,
  request: ReplayRequest
): Promise<{ runs: ReplayRun[]; skipped: string[] } | { refused: string }> => {
  const db = createDb(env);
  const [candidate, live] = await Promise.all([
    revisionToRun(db, request.revision),
    liveRevision(db, request.agent),
  ]);
  if (!(candidate && live)) {
    return { refused: "No such revision, or no live revision to compare" };
  }
  const rows: CaseRow[] =
    request.caseIds.length === 0
      ? []
      : await db
          .select({
            id: ownerCase.id,
            action: ownerCase.action,
            subjectKind: ownerCase.subjectKind,
            subjectId: ownerCase.subjectId,
            sessionId: ownerCase.sessionId,
            storyId: ownerCase.storyId,
            entityIds: ownerCase.entityIds,
          })
          .from(ownerCase)
          .where(
            inArray(ownerCase.id, request.caseIds.slice(0, MAX_REPLAY_CASES))
          );
  const taken = new Set<string>();
  const skipped: string[] = [];
  const planned: {
    caseId: string | null;
    subject: PlaygroundSubject;
    revert: { kind: CorrectableKind; id: string } | null;
  }[] = [];
  for (const c of rows) {
    // oxlint-disable-next-line no-await-in-loop -- a few cases, one small read each
    const subject = await subjectOf(db, request.agent, c);
    if (!subject || taken.has(subject.id)) {
      skipped.push(c.id);
      continue;
    }
    taken.add(subject.id);
    planned.push({ caseId: c.id, subject, revert: revertOf(request.agent, c) });
  }
  const controls = await controlsOf(
    db,
    request.agent,
    Math.min(request.controls, MAX_CONTROLS),
    taken
  );
  for (const subject of controls) {
    planned.push({ caseId: null, subject, revert: null });
  }
  // Each column runs only the agent under test, on the revision it names.
  const column = (
    label: string,
    revision: string,
    plan: (typeof planned)[number]
  ) => ({
    label,
    ...(plan.revert ? { revert: plan.revert } : {}),
    reader: { run: false },
    storyEditor: { run: false },
    entityEditor: { run: false },
    [request.agent]: { run: true, revision },
  });
  const runs: ReplayRun[] = [];
  for (const plan of planned) {
    // oxlint-disable-next-line no-await-in-loop -- a few runs, each recorded then started
    const started = await startPlayground(env, {
      subject: plan.subject,
      startedBy: request.startedBy,
      note: plan.caseId
        ? `Replay of ${plan.caseId}: r${live.n} beside r${candidate.n}`
        : `Control: r${live.n} beside r${candidate.n}`,
      columns: [
        column(`Live r${live.n}`, live.id, plan),
        column(`Candidate r${candidate.n}`, candidate.id, plan),
      ],
    });
    if ("refused" in started) {
      skipped.push(plan.caseId ?? plan.subject.id);
      continue;
    }
    runs.push({
      runId: started.runId,
      caseId: plan.caseId,
      subject: plan.subject,
    });
  }
  return { runs, skipped };
};

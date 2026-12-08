import type { Database } from "@world-ledger/db";
import { ownerCase } from "@world-ledger/db/schema/cases";
import type { CaseAction } from "@world-ledger/db/schema/cases";
import { newId } from "@world-ledger/domain/ids";
import type { CaseScope, FaultKind } from "@world-ledger/domain/vocabulary";
import { and, eq } from "drizzle-orm";

import { caseContext } from "./context";
import type { CaseContext, CaseSubject } from "./context";

// Every owner action leaves a case (LEARNING-PLAN.md §3): written pending before the action, with
// its why and its context, finished with what the action returned, and dropped if the action
// fails, so a case exists for each action that went through and for nothing else.

export interface Why {
  reason: string;
  fault: FaultKind;
  scope: CaseScope;
}

export interface CaseInput {
  action: CaseAction;
  subject: CaseSubject;
  why: Why;
  author: string;
}

export interface CaseEnd {
  after?: unknown;
  outcome?: unknown;
}

const EMPTY: CaseContext = {
  label: null,
  agent: null,
  sessionId: null,
  model: null,
  promptRevision: null,
  sourceId: null,
  storyId: null,
  entityIds: [],
  kindKey: null,
  before: null,
};

/** A pending case, with its context; a context that cannot be read leaves the case without it. */
export const openCase = async (
  db: Database,
  input: CaseInput
): Promise<string> => {
  const context = await caseContext(db, input.subject, input.why.fault).catch(
    () => EMPTY
  );
  const id = newId("cs");
  await db.insert(ownerCase).values({
    id,
    action: input.action,
    status: "pending",
    subjectKind: input.subject.kind,
    subjectId: input.subject.id,
    subjectLabel: context.label,
    reason: input.why.reason,
    fault: input.why.fault,
    scope: input.why.scope,
    author: input.author,
    agent: context.agent,
    sessionId: context.sessionId,
    model: context.model,
    promptRevision: context.promptRevision,
    sourceId: context.sourceId,
    storyId: context.storyId,
    entityIds: context.entityIds,
    kindKey: context.kindKey,
    before: context.before,
  });
  return id;
};

/**
 * A development session's case, to try the learning loop on production's data (LEARNING-PLAN.md
 * §11, step 12): captured as an owner's would be, with no action behind it, and marked "trial" so
 * no production session sees it as a precedent and only a trial run of the teacher reads it.
 */
export const trialCase = async (
  db: Database,
  subject: CaseSubject,
  why: Why
): Promise<{ id: string; agent: string | null; sessionId: string | null }> => {
  const context = await caseContext(db, subject, why.fault);
  const id = newId("cs");
  await db.insert(ownerCase).values({
    id,
    action: "note",
    status: "trial",
    subjectKind: subject.kind,
    subjectId: subject.id,
    subjectLabel: context.label,
    reason: why.reason,
    fault: why.fault,
    scope: why.scope,
    author: "session",
    agent: context.agent,
    sessionId: context.sessionId,
    model: context.model,
    promptRevision: context.promptRevision,
    sourceId: context.sourceId,
    storyId: context.storyId,
    entityIds: context.entityIds,
    kindKey: context.kindKey,
    before: context.before,
    doneAt: new Date(),
  });
  return { id, agent: context.agent, sessionId: context.sessionId };
};

export const finishCase = async (
  db: Database,
  id: string,
  end: CaseEnd,
  now = () => new Date()
) => {
  await db
    .update(ownerCase)
    .set({
      status: "done",
      // Left as they are when not given: a redo's editor may have written its own `after`.
      ...(end.after === undefined ? {} : { after: end.after }),
      ...(end.outcome === undefined ? {} : { outcome: end.outcome }),
      doneAt: now(),
    })
    .where(eq(ownerCase.id, id));
};

/** A pending case whose action failed. */
export const dropCase = async (db: Database, id: string) => {
  await db
    .delete(ownerCase)
    .where(and(eq(ownerCase.id, id), eq(ownerCase.status, "pending")));
};

/** Runs an action inside its case: opened before, finished after, dropped if it throws. */
export const withCase = async <T>(
  db: Database,
  input: CaseInput,
  act: () => Promise<T>,
  end: (result: T) => CaseEnd = (result) => ({ outcome: result })
): Promise<T> => {
  const id = await openCase(db, input);
  let result: T;
  try {
    result = await act();
  } catch (error) {
    await dropCase(db, id);
    throw error;
  }
  await finishCase(db, id, end(result));
  return result;
};

/**
 * One action on several subjects, one reason: a case for each, so each subject's history holds
 * it. The cases are opened in turn, since D1 serves one query at a time.
 */
export const withCases = async <T>(
  db: Database,
  input: Omit<CaseInput, "subject">,
  subjects: CaseSubject[],
  act: () => Promise<T>,
  end: (result: T, subject: CaseSubject) => CaseEnd = (result) => ({
    outcome: result,
  })
): Promise<T> => {
  const ids: string[] = [];
  for (const subject of subjects) {
    // oxlint-disable-next-line no-await-in-loop -- in turn, so the cases keep the subjects' order
    ids.push(await openCase(db, { ...input, subject }));
  }
  let result: T;
  try {
    result = await act();
  } catch (error) {
    for (const id of ids) {
      // oxlint-disable-next-line no-await-in-loop -- a few deletes, one at a time as D1 serves them
      await dropCase(db, id);
    }
    throw error;
  }
  for (const [i, id] of ids.entries()) {
    const subject = subjects[i];
    if (subject) {
      // oxlint-disable-next-line no-await-in-loop -- a few updates, one at a time as D1 serves them
      await finishCase(db, id, end(result, subject));
    }
  }
  return result;
};

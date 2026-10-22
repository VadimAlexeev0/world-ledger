import type { Database } from "@world-ledger/db";
import { caseUse, ownerCase } from "@world-ledger/db/schema/cases";
import type { CaseScope, FaultKind } from "@world-ledger/ledger/vocabulary";
import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

// Precedents (LEARNING-PLAN.md §5): for one agent's session, up to three of the owner's cases about
// that agent's work, nearest first: the same story or entity, then the same source for the reader,
// then the same kind, then everywhere. A case reaches only as far as its scope: "this record"
// only its own story or entity, "this source" that source's documents. Each query is bounded.

export type PrecedentAgent = "reader" | "story_editor" | "entity_editor";

export interface PrecedentQuery {
  agent: PrecedentAgent;
  storyId?: string;
  entityId?: string;
  sourceId?: string;
  // The story's event family or the entity's type, for "this kind".
  kindKey?: string | null;
}

export interface Precedent {
  caseId: string;
  at: Date;
  about: string | null;
  action: string;
  fault: FaultKind;
  scope: CaseScope;
  reason: string;
}

export const MAX_PRECEDENTS = 3;
// Each tier reads a few more than it needs, for the ones the others already chose.
const POOL = 6;

// Actions that teach nothing about the agents' work.
export const NOT_PRECEDENTS = [
  "teach",
  "pause_source",
  "resume_source",
  "read_now",
  "edit_again",
  "audit",
  "processing_on",
  "processing_off",
  "prompt_live",
  "prompt_reject",
  "prompt_rollback",
  "prompt_draft",
] as const;

const pick = (db: Database, where: SQL | undefined) =>
  db
    .select({
      caseId: ownerCase.id,
      at: ownerCase.createdAt,
      about: ownerCase.subjectLabel,
      action: ownerCase.action,
      fault: ownerCase.fault,
      scope: ownerCase.scope,
      reason: ownerCase.reason,
    })
    .from(ownerCase)
    .where(
      and(
        where,
        eq(ownerCase.status, "done"),
        notInArray(ownerCase.action, [...NOT_PRECEDENTS])
      )
    )
    .orderBy(desc(ownerCase.createdAt))
    .limit(POOL);

/** The tiers' conditions for this session, nearest first. */
const tiers = (q: PrecedentQuery): (SQL | undefined)[] => {
  const mine = eq(ownerCase.agent, q.agent);
  const out: (SQL | undefined)[] = [];
  if (q.storyId) {
    out.push(and(eq(ownerCase.storyId, q.storyId), mine));
  }
  if (q.entityId) {
    out.push(
      and(
        eq(ownerCase.subjectKind, "entity"),
        eq(ownerCase.subjectId, q.entityId),
        mine
      )
    );
  }
  if (q.sourceId) {
    out.push(
      and(
        eq(ownerCase.sourceId, q.sourceId),
        eq(ownerCase.scope, "source"),
        mine
      )
    );
  }
  if (q.kindKey) {
    out.push(
      and(mine, eq(ownerCase.scope, "kind"), eq(ownerCase.kindKey, q.kindKey))
    );
  }
  out.push(and(mine, eq(ownerCase.scope, "everywhere")));
  return out;
};

/** Up to three precedents for a session, nearest first, each once. */
export const precedentsFor = async (
  db: Database,
  q: PrecedentQuery
): Promise<Precedent[]> => {
  const chosen: Precedent[] = [];
  for (const where of tiers(q)) {
    if (chosen.length >= MAX_PRECEDENTS) {
      break;
    }
    // oxlint-disable-next-line no-await-in-loop -- nearest first: a later tier only fills what is left
    const rows = await pick(db, where);
    for (const row of rows) {
      if (
        chosen.length < MAX_PRECEDENTS &&
        !chosen.some((c) => c.caseId === row.caseId)
      ) {
        chosen.push(row);
      }
    }
  }
  return chosen;
};

/** Which cases a session was shown, for the Learning tab. */
export const recordPrecedents = async (
  db: Database,
  use: {
    sessionId: string;
    agent: PrecedentAgent;
    subjectId: string;
    caseIds: readonly string[];
  }
) => {
  if (use.caseIds.length === 0) {
    return;
  }
  await db
    .insert(caseUse)
    .values(
      use.caseIds.map((caseId) => ({
        caseId,
        sessionId: use.sessionId,
        agent: use.agent,
        subjectId: use.subjectId,
      }))
    )
    .onConflictDoNothing();
};

/** The sessions each case was shown to. */
export const usesOf = (db: Database, caseIds: readonly string[]) =>
  caseIds.length === 0
    ? Promise.resolve([])
    : db
        .select()
        .from(caseUse)
        .where(inArray(caseUse.caseId, [...caseIds]));

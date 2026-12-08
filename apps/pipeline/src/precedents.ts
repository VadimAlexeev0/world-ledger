import type { PrecedentCase } from "@world-ledger/agents/learning/precedents";
import type { Database } from "@world-ledger/db";
import { document } from "@world-ledger/db/schema/ingest";
import { entity, event } from "@world-ledger/db/schema/ledger";
import {
  precedentsFor,
  recordPrecedents,
} from "@world-ledger/store/cases/precedents";
import type {
  PrecedentAgent,
  PrecedentQuery,
} from "@world-ledger/store/cases/precedents";
import { asc, eq } from "drizzle-orm";

// A session's precedents (LEARNING-PLAN.md §5), read in its own step so a replay shows the same,
// and recorded against the session once it is open. A failed read never holds a session up.

export interface SessionPrecedents {
  ids: string[];
  cases: PrecedentCase[];
}

const NONE: SessionPrecedents = { ids: [], cases: [] };

export const sessionPrecedents = async (
  db: Database,
  query: PrecedentQuery
): Promise<SessionPrecedents> => {
  try {
    const found = await precedentsFor(db, query);
    return {
      ids: found.map((p) => p.caseId),
      cases: found.map((p) => ({
        date: p.at.toISOString().slice(0, 10),
        about: p.about,
        action: p.action,
        fault: p.fault,
        scope: p.scope,
        reason: p.reason,
      })),
    };
  } catch (error) {
    console.error("precedents not read", error);
    return NONE;
  }
};

/** The reader's: its document's source. */
export const readerPrecedents = async (db: Database, documentId: string) => {
  const [row] = await db
    .select({ sourceId: document.sourceId })
    .from(document)
    .where(eq(document.id, documentId));
  return row
    ? sessionPrecedents(db, { agent: "reader", sourceId: row.sourceId })
    : NONE;
};

/** The family of a story's first event: its kind, for precedents that reach a kind. */
const storyFamily = async (db: Database, storyId: string) => {
  try {
    const [row] = await db
      .select({ family: event.family })
      .from(event)
      .where(eq(event.storyId, storyId))
      .orderBy(asc(event.timeStart))
      .limit(1);
    return row?.family ?? null;
  } catch {
    return null;
  }
};

/** An entity's type: its kind, for precedents that reach a kind. */
const entityType = async (db: Database, entityId: string) => {
  try {
    const [row] = await db
      .select({ type: entity.type })
      .from(entity)
      .where(eq(entity.id, entityId));
    return row?.type ?? null;
  } catch {
    return null;
  }
};

/**
 * The story editor's: the cases from `cases` (production's), the story's kind from `ledger`, which
 * is production's too except in the playground, whose copies keep production's IDs.
 */
export const storyPrecedents = async (
  cases: Database,
  ledger: Database,
  storyId: string
) =>
  sessionPrecedents(cases, {
    agent: "story_editor",
    storyId,
    kindKey: await storyFamily(ledger, storyId),
  });

/** The entity editor's, as the story editor's. */
export const entityPrecedents = async (
  cases: Database,
  ledger: Database,
  entityId: string
) =>
  sessionPrecedents(cases, {
    agent: "entity_editor",
    entityId,
    kindKey: await entityType(ledger, entityId),
  });

export const notePrecedents = async (
  db: Database,
  sessionId: string,
  agent: PrecedentAgent,
  subjectId: string,
  shown: SessionPrecedents
) => {
  try {
    await recordPrecedents(db, {
      sessionId,
      agent,
      subjectId,
      caseIds: shown.ids,
    });
  } catch (error) {
    console.error("precedents not recorded", error);
  }
};

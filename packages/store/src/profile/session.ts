import type { Database } from "@world-ledger/db";
import { agentSession, marker } from "@world-ledger/db/schema/ledger";
import { newId } from "@world-ledger/domain/ids";

// An entity editor session's operational records beside the ledger: its row, and a marker when it
// fails (architecture.md §8: nothing ends silently). Turns and the close are the reader's functions
// in sessions.ts, which take any session.

export const openEntitySession = async (
  db: Database,
  {
    id,
    entityId,
    promptRevision = null,
  }: { id: string; entityId: string; promptRevision?: string | null }
): Promise<void> => {
  await db
    .insert(agentSession)
    .values({
      id,
      agent: "entity_editor",
      subjectKind: "entity",
      subjectId: entityId,
      promptRevision,
    })
    .onConflictDoNothing();
};

const FAILURE_PRIORITY = 2;

/** A failed entity editor run leaves a marker on its entity, final when the model refused. */
export const markEditorFailure = async (
  db: Database,
  failure: {
    entityId: string;
    sessionId: string;
    reason: string;
    refused: boolean;
  }
): Promise<void> => {
  await db.insert(marker).values({
    id: newId("mk"),
    subjectKind: "entity",
    subjectId: failure.entityId,
    kind: failure.refused ? "refusal" : "session_failure",
    origin: "rule",
    reason: failure.reason,
    evidence: { session: failure.sessionId },
    priority: FAILURE_PRIORITY,
  });
};

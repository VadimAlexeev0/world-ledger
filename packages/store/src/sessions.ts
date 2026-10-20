import type { Usage } from "@world-ledger/agent/model";
import type { TurnRecord } from "@world-ledger/agent/session";
import type { Database } from "@world-ledger/db";
import { document } from "@world-ledger/db/schema/ingest";
import {
  agentSession,
  agentTurn,
  marker,
} from "@world-ledger/db/schema/ledger";
import { newId } from "@world-ledger/ledger/ids";
import type { Agent, SessionStatus } from "@world-ledger/ledger/vocabulary";
import { and, eq, inArray, sql } from "drizzle-orm";

// What a session leaves beside the ledger: its row, one row per model turn with usage and outcome,
// and how its document ended. These are operational records, written by the session itself; the
// ledger proper is written only by the Ledger writer.

export interface SessionSubject {
  id: string;
  agent: Agent;
  documentId: string;
}

/** The session's row, once; its document is being processed. */
export const openSession = async (
  db: Database,
  { id, agent, documentId }: SessionSubject
): Promise<void> => {
  await db.batch([
    db
      .insert(agentSession)
      .values({ id, agent, subjectKind: "document", subjectId: documentId })
      .onConflictDoNothing(),
    db
      .update(document)
      .set({ status: "processing" })
      .where(
        and(
          eq(document.id, documentId),
          inArray(document.status, ["fetched", "processing"])
        )
      ),
  ]);
};

/** One model turn, and the session's running totals. A retried step rewrites its turn. */
export const recordTurn = async (
  db: Database,
  sessionId: string,
  turn: TurnRecord,
  totals: Usage
): Promise<void> => {
  const row = {
    sessionId,
    n: turn.n,
    phase: turn.phase,
    model: turn.model,
    provider: turn.provider,
    effort: turn.effort,
    inputTokens: turn.usage.inputTokens,
    cachedTokens: turn.usage.cachedTokens,
    outputTokens: turn.usage.outputTokens,
    reasoningTokens: turn.usage.reasoningTokens,
    costUsd: turn.usage.costUsd,
    latencyMs: turn.latencyMs,
    stopReason: turn.finish,
    outcome: turn.outcome,
    errors: turn.errors.length > 0 ? turn.errors : null,
  };
  const { sessionId: _session, n: _n, ...update } = row;
  await db.batch([
    db
      .insert(agentTurn)
      .values(row)
      .onConflictDoUpdate({
        target: [agentTurn.sessionId, agentTurn.n],
        set: update,
      }),
    db
      .update(agentSession)
      .set({
        turns: turn.n,
        inputTokens: totals.inputTokens,
        cachedTokens: totals.cachedTokens,
        outputTokens: totals.outputTokens,
        reasoningTokens: totals.reasoningTokens,
        costUsd: totals.costUsd,
      })
      .where(eq(agentSession.id, sessionId)),
  ]);
};

export interface SessionEnd {
  status: Exclude<SessionStatus, "running">;
  outcome: string;
  // Whether the self-check changed anything.
  revised: boolean;
  transcriptKey: string | null;
}

export const closeSession = async (
  db: Database,
  sessionId: string,
  end: SessionEnd
): Promise<void> => {
  await db
    .update(agentSession)
    .set({
      status: end.status,
      outcome: end.outcome,
      checkChanges: end.revised ? 1 : 0,
      transcriptKey: end.transcriptKey,
      endedAt: new Date(),
    })
    .where(eq(agentSession.id, sessionId));
};

export interface DocumentEnd {
  documentId: string;
  sessionId: string;
  status: "skipped" | "failed";
  reason: string;
  // A refusal or moderation stop, which is final and marked as such.
  refused?: boolean;
}

const FAILURE_PRIORITY = 1;

/**
 * A document the reader skipped or could not file: it ends with its reason, and a failure leaves
 * a marker (ARCHITECTURE.md §8: no document is dropped silently). A processed one is left alone.
 */
export const endDocument = async (
  db: Database,
  end: DocumentEnd
): Promise<void> => {
  const close = db
    .update(document)
    .set({
      status: end.status,
      failureReason: end.reason,
      processedAt: new Date(),
    })
    .where(
      and(
        eq(document.id, end.documentId),
        sql`${document.status} != 'processed'`
      )
    );
  if (end.status === "skipped") {
    await close;
    return;
  }
  await db.batch([
    close,
    db.insert(marker).values({
      id: newId("mk"),
      subjectKind: "document",
      subjectId: end.documentId,
      kind: end.refused ? "refusal" : "session_failure",
      origin: "rule",
      reason: end.reason,
      evidence: { session: end.sessionId },
      priority: FAILURE_PRIORITY,
    }),
  ]);
};

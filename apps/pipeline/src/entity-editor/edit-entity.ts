import type { EntityEditorPrompts } from "@world-ledger/agents/entity-editor/prompt";
import { makeEntityEditorSpec } from "@world-ledger/agents/entity-editor/spec";
import type {
  Wikidata,
  WikidataItems,
} from "@world-ledger/agents/wikidata/search";
import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import { edition } from "@world-ledger/db/schema/ledger";
import { pendingNotes, settleNotes } from "@world-ledger/store/cases/redo";
import { freshItem } from "@world-ledger/store/profile/dossier";
import { materialChange } from "@world-ledger/store/profile/material";
import { entityEditorPorts } from "@world-ledger/store/profile/ports";
import {
  markEditorFailure,
  openEntitySession,
} from "@world-ledger/store/profile/session";
import {
  closeSession,
  recordTurn,
  resolveFailures,
} from "@world-ledger/store/sessions";
import { WorkflowEntrypoint } from "cloudflare:workers";
import type {
  WorkflowEvent,
  WorkflowStep,
  WorkflowStepConfig,
} from "cloudflare:workers";
import { and, eq, max } from "drizzle-orm";

import { EUROPE } from "../placement";
import { entityPrecedents, notePrecedents } from "../precedents";
import { livePrompt } from "../prompts";
import { loadChoices, readerModel } from "../reader/context";
import { sessionIdOf, transcriptKey } from "../reader/read-document";
import type { StepKind } from "../reader/run";
import { bucketStore, spilling } from "../reader/spill";
import type { EditEntityParams } from "../rpc";
import { runEntityEditor } from "./run";
import type { EntityEditorEnding } from "./run";

// The EditEntity Workflow (architecture.md §6): one entity editor run per entity revision, keyed by
// both, started by the Ledger writer once the entity has been quiet for 15 minutes. Code decides
// first whether it needs its editor; each model turn is a step retried on its own; the result goes to
// the writer's profile call; the transcript is archived to R2 when it ends.

const TURN: WorkflowStepConfig = {
  retries: { limit: 3, delay: "30 seconds", backoff: "exponential" },
  timeout: "15 minutes",
};
const QUICK: WorkflowStepConfig = {
  retries: { limit: 5, delay: "5 seconds", backoff: "exponential" },
  timeout: "2 minutes",
};
const CONFIG: Record<StepKind, WorkflowStepConfig> = {
  turn: TURN,
  quick: QUICK,
};

/** The Workflow instance of an entity's revision: starting it twice is a no-op. */
export const editEntityInstance = (entityId: string, revision: number) =>
  `${entityId}-${revision}`;

/** Wikidata through the one gate every session shares: names and items. */
export const gateWikidata = (env: Env): Wikidata & WikidataItems => {
  const gate = env.WIKIDATA.getByName("global", EUROPE);
  return {
    search: (query, language) => gate.search(query, language),
    item: (qid) => gate.item(qid),
  };
};

/** An entity's latest profile edition, or null before its first. */
const profileRevision = async (db: Database, entityId: string) => {
  const [row] = await db
    .select({ revision: max(edition.revision) })
    .from(edition)
    .where(
      and(eq(edition.subjectKind, "entity"), eq(edition.subjectId, entityId))
    );
  return row?.revision ?? null;
};

export class EditEntity extends WorkflowEntrypoint<Env, EditEntityParams> {
  async run(
    event: Readonly<WorkflowEvent<EditEntityParams>>,
    step: WorkflowStep
  ): Promise<string> {
    const { entityId, revision } = event.payload;
    const sessionId = sessionIdOf(event.instanceId, event.timestamp);
    const db = createDb(this.env);
    const wikidata = gateWikidata(this.env);
    const ledger = this.env.LEDGER.getByName("global", EUROPE);
    // The live prompt revision, read once: a replay runs the same text.
    const prompt = await step.do("prompt", QUICK, () =>
      livePrompt(db, "entityEditor")
    );
    // The owner's notes from "Redo with my note": a note asks for a profile, so the run edits.
    const { notes, edition: before } = await step.do(
      "notes",
      QUICK,
      async () => ({
        notes: await pendingNotes(db, "entity", entityId),
        edition: await profileRevision(db, entityId),
      })
    );
    // The owner's past corrections of the editor's work, nearest first (learning.md §5).
    const precedents = await step.do("precedents", QUICK, () =>
      entityPrecedents(db, db, entityId)
    );
    const ending = await runEntityEditor({
      spec: makeEntityEditorSpec({
        prompts: prompt.parts as Partial<EntityEditorPrompts>,
        notes: notes.map((n) => n.note),
        precedents: precedents.cases,
      }),
      sessionId,
      entityId,
      revision,
      // A turn's output past the step limit is kept in R2 beside the transcript.
      step: spilling(
        (name, kind, work) => step.do(name, CONFIG[kind], work),
        bucketStore(this.env.DOCUMENTS),
        `sessions/${sessionId}/steps`
      ),
      ports: () => entityEditorPorts(db, wikidata),
      model: readerModel(this.env, await loadChoices(db)),
      materiality: async () =>
        notes.length > 0
          ? { mode: "edit" as const, reason: "the owner asked, with a note" }
          : await materialChange(db, entityId),
      enrichment: () => freshItem(db, wikidata, entityId),
      open: async () => {
        await openEntitySession(db, {
          id: sessionId,
          entityId,
          promptRevision: prompt.revision,
        });
        await notePrecedents(
          db,
          sessionId,
          "entity_editor",
          entityId,
          precedents
        );
      },
      profile: (write) => ledger.profile(write),
      record: (turn, totals) => recordTurn(db, sessionId, turn, totals),
    });
    await step.do("end", QUICK, async () => {
      await this.end(entityId, revision, sessionId, ending);
      return ending.status;
    });
    if (notes.length > 0) {
      await step.do("notes settled", QUICK, async () => {
        await settleNotes(
          db,
          notes.map((n) => n.caseId),
          {
            sessionId,
            status: ending.status,
            outcome: ending.outcome,
            revisionBefore: before,
            revisionAfter: await profileRevision(db, entityId),
          }
        );
        return notes.length;
      });
    }
    return ending.outcome;
  }

  /** The transcript to R2 and the session closed, a failure marked, and the writer told it ended. */
  private async end(
    entityId: string,
    revision: number,
    sessionId: string,
    ending: EntityEditorEnding
  ): Promise<void> {
    const db = createDb(this.env);
    const { state } = ending;
    if (state) {
      const key = transcriptKey(sessionId);
      await this.env.DOCUMENTS.put(
        key,
        JSON.stringify({
          sessionId,
          entityId,
          revision,
          status: ending.status,
          outcome: ending.outcome,
          receipt: ending.receipt,
          usage: state.usage,
          messages: [...state.archive, ...state.messages],
        }),
        { httpMetadata: { contentType: "application/json" } }
      );
      await closeSession(db, sessionId, {
        status: ending.status,
        outcome: ending.outcome,
        revised: ending.revised,
        transcriptKey: key,
      });
    }
    // A failure is marked; a run that did not fail, with or without a session, ends the
    // failures an earlier run left.
    await (ending.status === "failed"
      ? markEditorFailure(db, {
          entityId,
          sessionId,
          reason: ending.outcome,
          refused: ending.outcome.startsWith("refused"),
        })
      : resolveFailures(db, "entity", entityId));
    if (!ending.receipt) {
      await this.env.LEDGER.getByName("global", EUROPE).entityEditEnded(
        entityId,
        revision
      );
    }
  }
}

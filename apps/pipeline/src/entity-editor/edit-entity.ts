import type { EntityEditorPrompts } from "@world-ledger/agent/entity-editor/prompt";
import { makeEntityEditorSpec } from "@world-ledger/agent/entity-editor/spec";
import type { Wikidata, WikidataItems } from "@world-ledger/agent/wikidata";
import { createDb } from "@world-ledger/db";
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

import { EUROPE } from "../placement";
import { livePrompt } from "../prompts";
import { readerModel } from "../reader/context";
import { sessionIdOf, transcriptKey } from "../reader/read-document";
import type { StepKind } from "../reader/run";
import { bucketStore, spilling } from "../reader/spill";
import type { EditEntityParams } from "../rpc";
import { runEntityEditor } from "./run";
import type { EntityEditorEnding } from "./run";

// The EditEntity Workflow (ARCHITECTURE.md §6): one entity editor run per entity revision, keyed by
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
    const ending = await runEntityEditor({
      spec: makeEntityEditorSpec({
        prompts: prompt.parts as Partial<EntityEditorPrompts>,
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
      model: readerModel(this.env),
      materiality: () => materialChange(db, entityId),
      enrichment: () => freshItem(db, wikidata, entityId),
      open: () =>
        openEntitySession(db, {
          id: sessionId,
          entityId,
          promptRevision: prompt.revision,
        }),
      profile: (write) => ledger.profile(write),
      record: (turn, totals) => recordTurn(db, sessionId, turn, totals),
    });
    await step.do("end", QUICK, async () => {
      await this.end(entityId, revision, sessionId, ending);
      return ending.status;
    });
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

import type { EditorPrompts } from "@world-ledger/agent/editor/prompt";
import { makeStoryEditorSpec } from "@world-ledger/agent/editor/spec";
import { createDb } from "@world-ledger/db";
import { editorPorts } from "@world-ledger/store/editing/ports";
import { loadStoryView } from "@world-ledger/store/editing/view";
import {
  closeSession,
  markEditorFailure,
  openEditorSession,
  recordTurn,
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
import type { EditStoryParams } from "../rpc";
import { runEditor } from "./run";
import type { EditorEnding } from "./run";

// The EditStory Workflow (ARCHITECTURE.md §6): one story editor session per story revision, keyed
// by both, started by the Ledger writer once the story has gone quiet. Each model turn is a step
// retried on its own; the story is loaded once, in a step, so a resumed session checks against what
// the model was shown. The edition goes through the writer, and the transcript to R2.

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

export class EditStory extends WorkflowEntrypoint<Env, EditStoryParams> {
  async run(
    event: Readonly<WorkflowEvent<EditStoryParams>>,
    step: WorkflowStep
  ): Promise<string> {
    const { storyId, revision } = event.payload;
    const sessionId = sessionIdOf(event.instanceId, event.timestamp);
    const db = createDb(this.env);
    const ledger = this.env.LEDGER.getByName("global", EUROPE);

    // The live prompt revision, read once: a replay runs the same text.
    const prompt = await step.do("prompt", QUICK, () =>
      livePrompt(db, "storyEditor")
    );
    await step.do("open", QUICK, async () => {
      await openEditorSession(db, {
        id: sessionId,
        agent: "story_editor",
        subjectKind: "story",
        subjectId: storyId,
        promptRevision: prompt.revision,
      });
      return sessionId;
    });
    const ending = await runEditor({
      spec: makeStoryEditorSpec({
        prompts: prompt.parts as Partial<EditorPrompts>,
      }),
      sessionId,
      revision,
      // A step's output past the step limit (a long story's view) is kept in R2.
      step: spilling(
        (name, kind, work) => step.do(name, CONFIG[kind], work),
        bucketStore(this.env.DOCUMENTS),
        `sessions/${sessionId}/steps`
      ),
      load: () => loadStoryView(db, storyId),
      ports: editorPorts(db),
      model: readerModel(this.env),
      edit: (edit) => ledger.edit(edit),
      record: (turn, totals) => recordTurn(db, sessionId, turn, totals),
    });
    await step.do("end", QUICK, async () => {
      await this.end(storyId, revision, sessionId, ending);
      return ending.status;
    });
    return ending.outcome;
  }

  /** The transcript to R2, the session closed, a failure marked, and the story released. */
  private async end(
    storyId: string,
    revision: number,
    sessionId: string,
    ending: EditorEnding
  ): Promise<void> {
    const db = createDb(this.env);
    const key = transcriptKey(sessionId);
    const { state } = ending;
    await this.env.DOCUMENTS.put(
      key,
      JSON.stringify({
        sessionId,
        storyId,
        revision,
        status: ending.status,
        outcome: ending.outcome,
        receipt: ending.receipt,
        usage: state.usage,
        messages: [...state.archive, ...state.messages],
      }),
      { httpMetadata: { contentType: "application/json" } }
    );
    const check = state.results.check as
      | { revised?: string | null; changes?: number }
      | undefined;
    await closeSession(db, sessionId, {
      status: ending.status,
      outcome: ending.outcome,
      revised: Boolean(check?.revised),
      changes: check?.changes ?? 0,
      transcriptKey: key,
    });
    if (ending.status === "failed") {
      await markEditorFailure(db, {
        subjectKind: "story",
        subjectId: storyId,
        sessionId,
        reason: ending.outcome,
        refused: ending.refused,
      });
    }
    await this.env.LEDGER.getByName("global", EUROPE).release(
      storyId,
      revision
    );
  }
}

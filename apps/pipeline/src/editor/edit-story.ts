import type { EditorPrompts } from "@world-ledger/agents/editor/prompt";
import { makeStoryEditorSpec } from "@world-ledger/agents/editor/spec";
import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import { story } from "@world-ledger/db/schema/ledger";
import { pendingNotes, settleNotes } from "@world-ledger/store/cases/redo";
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
import { eq } from "drizzle-orm";

import { EUROPE } from "../placement";
import { notePrecedents, storyPrecedents } from "../precedents";
import { livePrompt } from "../prompts";
import { loadChoices, readerModel } from "../reader/context";
import { sessionIdOf, transcriptKey } from "../reader/read-document";
import type { StepKind } from "../reader/run";
import { bucketStore, spilling } from "../reader/spill";
import type { EditStoryParams } from "../rpc";
import { runEditor } from "./run";
import type { EditorEnding } from "./run";

// The EditStory Workflow (architecture.md §6): one story editor session per story revision, keyed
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

/** A story's current edition number, or null when it is gone. */
const storyRevision = async (db: Database, storyId: string) => {
  const [row] = await db
    .select({ revision: story.revision })
    .from(story)
    .where(eq(story.id, storyId));
  return row?.revision ?? null;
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
    // The owner's notes from "Redo with my note", and the edition they asked about.
    const asked = await step.do("notes", QUICK, async () => ({
      notes: await pendingNotes(db, "story", storyId),
      revision: await storyRevision(db, storyId),
    }));
    // The owner's past corrections of the editor's work, nearest first (learning.md §5).
    const precedents = await step.do("precedents", QUICK, () =>
      storyPrecedents(db, db, storyId)
    );
    await step.do("open", QUICK, async () => {
      await openEditorSession(db, {
        id: sessionId,
        agent: "story_editor",
        subjectKind: "story",
        subjectId: storyId,
        promptRevision: prompt.revision,
      });
      await notePrecedents(db, sessionId, "story_editor", storyId, precedents);
      return sessionId;
    });
    const ending = await runEditor({
      spec: makeStoryEditorSpec({
        prompts: prompt.parts as Partial<EditorPrompts>,
        notes: asked.notes.map((n) => n.note),
        precedents: precedents.cases,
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
      model: readerModel(this.env, await loadChoices(db)),
      edit: (edit) => ledger.edit(edit),
      record: (turn, totals) => recordTurn(db, sessionId, turn, totals),
    });
    await step.do("end", QUICK, async () => {
      await this.end(storyId, revision, sessionId, ending);
      return ending.status;
    });
    if (asked.notes.length > 0) {
      await step.do("notes settled", QUICK, async () => {
        await settleNotes(
          db,
          asked.notes.map((n) => n.caseId),
          {
            sessionId,
            status: ending.status,
            outcome: ending.outcome,
            revisionBefore: asked.revision,
            revisionAfter: await storyRevision(db, storyId),
          }
        );
        return asked.notes.length;
      });
    }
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

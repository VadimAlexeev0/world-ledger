import type { ReaderContext } from "@world-ledger/agents/reader/ports";
import type { ReaderPrompts } from "@world-ledger/agents/reader/prompt";
import { makeReaderSpec } from "@world-ledger/agents/reader/spec";
import { createDb } from "@world-ledger/db";
import {
  closeSession,
  endDocument,
  openSession,
  recordTurn,
} from "@world-ledger/store/sessions";
import { WorkflowEntrypoint } from "cloudflare:workers";
import type {
  WorkflowEvent,
  WorkflowStep,
  WorkflowStepConfig,
} from "cloudflare:workers";

import { EUROPE } from "../placement";
import { notePrecedents, readerPrecedents } from "../precedents";
import { livePrompt } from "../prompts";
import type { ReadDocumentParams } from "../rpc";
import { readerContext, loadChoices, readerModel } from "./context";
import { runReader } from "./run";
import type { ReaderEnding, StepKind } from "./run";
import { bucketStore, spilling } from "./spill";

// The ReadDocument Workflow (architecture.md §6): one reader session per captured document, keyed
// by the document's ID. Each model turn is a step retried on its own; a crash resumes at the last
// turn. The session's row, its turns and how its document ended are recorded as it goes, and its
// transcript is archived to R2 when it ends.

// A model turn can think for minutes; rate limits and server errors back off inside the call.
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

const RANDOM_CHARS = 10;
const TIME_CHARS = 9;

/** A session ID that a replay derives again: the start time and the instance, as newId lays them out. */
export const sessionIdOf = (instanceId: string, started: Date): string =>
  `ses_${started.getTime().toString(36).padStart(TIME_CHARS, "0")}${instanceId
    .replaceAll("-", "")
    .slice(0, RANDOM_CHARS)}`;

export const transcriptKey = (sessionId: string): string =>
  `sessions/${sessionId}.json`;

export class ReadDocument extends WorkflowEntrypoint<Env, ReadDocumentParams> {
  async run(
    event: Readonly<WorkflowEvent<ReadDocumentParams>>,
    step: WorkflowStep
  ): Promise<string> {
    const { documentId } = event.payload;
    const sessionId = sessionIdOf(event.instanceId, event.timestamp);
    const db = createDb(this.env);
    // Loaded once per run of the instance; steps run one at a time, so no two loads overlap.
    let loaded: ReaderContext | null = null;
    const context = async () => {
      loaded ??= await readerContext(this.env, documentId);
      return loaded;
    };

    // The live prompt revision, read once: a replay runs the same text.
    const prompt = await step.do("prompt", QUICK, () =>
      livePrompt(db, "reader")
    );
    // The owner's past corrections of the reader's work on this source (learning.md §5).
    const precedents = await step.do("precedents", QUICK, () =>
      readerPrecedents(db, documentId)
    );
    await step.do("open", QUICK, async () => {
      await openSession(db, {
        id: sessionId,
        agent: "reader",
        documentId,
        promptRevision: prompt.revision,
      });
      await notePrecedents(db, sessionId, "reader", documentId, precedents);
      return sessionId;
    });
    const ending = await runReader({
      spec: makeReaderSpec({
        prompts: prompt.parts as Partial<ReaderPrompts>,
        precedents: precedents.cases,
      }),
      sessionId,
      // A turn's output past the step limit is kept in R2 beside the transcript.
      step: spilling(
        (name, kind, work) => step.do(name, CONFIG[kind], work),
        bucketStore(this.env.DOCUMENTS),
        `sessions/${sessionId}/steps`
      ),
      context,
      model: readerModel(this.env, await loadChoices(db)),
      file: (filing, options) =>
        this.env.LEDGER.getByName("global", EUROPE).file(filing, options),
      record: (turn, totals) => recordTurn(db, sessionId, turn, totals),
    });
    await step.do("end", QUICK, async () => {
      await this.end(documentId, sessionId, ending);
      return ending.status;
    });
    return ending.outcome;
  }

  /** The transcript to R2, the session closed, and a document that was not filed ended with its reason. */
  private async end(
    documentId: string,
    sessionId: string,
    ending: ReaderEnding
  ): Promise<void> {
    const db = createDb(this.env);
    const key = transcriptKey(sessionId);
    const { state } = ending;
    await this.env.DOCUMENTS.put(
      key,
      JSON.stringify({
        sessionId,
        documentId,
        status: ending.status,
        outcome: ending.outcome,
        receipt: ending.receipt,
        usage: state.usage,
        messages: [...state.archive, ...state.messages],
      }),
      { httpMetadata: { contentType: "application/json" } }
    );
    const check = state.results.check as
      | { revised?: string | null }
      | undefined;
    await closeSession(db, sessionId, {
      status: ending.status,
      outcome: ending.outcome,
      revised: Boolean(check?.revised),
      transcriptKey: key,
    });
    if (ending.status !== "done") {
      await endDocument(db, {
        documentId,
        sessionId,
        status: ending.status,
        reason: ending.outcome,
        refused: ending.refused,
      });
    }
  }
}

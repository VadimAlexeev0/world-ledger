import type { Model, Usage } from "@world-ledger/agent/model";
import type { ReaderResult } from "@world-ledger/agent/reader/checks";
import type { ReaderContext } from "@world-ledger/agent/reader/ports";
import { readerSpec } from "@world-ledger/agent/reader/spec";
import { advance, newSession } from "@world-ledger/agent/session";
import type { SessionState, TurnRecord } from "@world-ledger/agent/session";
import type {
  FileOptions,
  FileOutcome,
  Filing,
  FilingReceipt,
} from "@world-ledger/store/filing/types";

import { reopenForConflict } from "./conflict";
import { applySessionDelta, sessionDelta } from "./session-delta";
import type { SessionDelta } from "./session-delta";

// A reader session as durable steps (ARCHITECTURE.md §1.4, §6): one model turn per step, each
// returning only what its turn changed, then the filing through the Ledger writer. A freshness
// conflict gives the session one more turn with the new events shown. Runtime-free: the Workflow
// supplies real steps and bindings, a test supplies functions.

export type StepKind = "turn" | "quick";

/** A durable step: the engine caches what it returns and replays it, so it returns JSON text. */
export type StepRunner = (
  name: string,
  kind: StepKind,
  work: () => Promise<string>
) => Promise<string>;

export interface ReaderDeps {
  sessionId: string;
  step: StepRunner;
  context: () => Promise<ReaderContext | null>;
  model: Model;
  // The Ledger writer's file call.
  file: (filing: Filing, options?: FileOptions) => Promise<FileOutcome>;
  // Records one model turn and the session's totals.
  record: (turn: TurnRecord, totals: Usage) => Promise<void>;
}

export interface ReaderEnding {
  state: SessionState;
  status: "done" | "skipped" | "failed";
  outcome: string;
  // A refusal or moderation stop, which is final.
  refused: boolean;
  receipt: FilingReceipt | null;
}

// A clock no ledger reaches: the last filing after a second conflict writes regardless.
const ANY_CLOCK = Number.MAX_SAFE_INTEGER;
const SHOWN_ERRORS = 3;

const ended = (
  state: SessionState,
  status: ReaderEnding["status"],
  outcome: string,
  receipt: FilingReceipt | null = null
): ReaderEnding => ({
  state,
  status,
  outcome,
  refused: outcome.startsWith("refused"),
  receipt,
});

/** How a session that stopped before filing ends. */
const stopped = (state: SessionState): ReaderEnding =>
  state.status === "skipped"
    ? ended(state, "skipped", state.outcome ?? "out of scope")
    : ended(state, "failed", state.outcome ?? "the session failed");

const filed = (state: SessionState, outcome: FileOutcome): ReaderEnding => {
  if ("receipt" in outcome) {
    const { receipt } = outcome;
    const notes =
      receipt.notes.length > 0 ? `; ${receipt.notes.join("; ")}` : "";
    return ended(
      state,
      "done",
      `filed at clock ${receipt.seq}${notes}`,
      receipt
    );
  }
  if ("invalid" in outcome) {
    return ended(
      state,
      "failed",
      `the filing no longer holds: ${outcome.invalid.slice(0, SHOWN_ERRORS).join("; ")}`
    );
  }
  return ended(state, "failed", "events kept arriving after the extra turn");
};

const filingOf = (
  ctx: ReaderContext,
  sessionId: string,
  result: ReaderResult
): Filing => ({
  sessionId,
  doc: {
    id: ctx.doc.id,
    sourceId: ctx.doc.source.id,
    language: ctx.doc.language,
  },
  result,
});

export const runReader = async (deps: ReaderDeps): Promise<ReaderEnding> => {
  let state = newSession(deps.sessionId);
  let turns = 0;
  const context = async (): Promise<ReaderContext> => {
    const ctx = await deps.context();
    if (!ctx) {
      throw new Error("the document has no captured body");
    }
    return ctx;
  };

  /** One model turn from `from`, saved as its change from the last saved state. */
  const turn = async (from: SessionState): Promise<SessionState> => {
    turns += 1;
    const base = state;
    const text = await deps.step(`turn ${turns}`, "turn", async () => {
      const next = await advance(readerSpec, from, await context(), deps.model);
      if (next.turn) {
        await deps.record(next.turn, next.state.usage);
      }
      return JSON.stringify(sessionDelta(base, next.state));
    });
    return applySessionDelta(base, JSON.parse(text) as SessionDelta);
  };

  const run = async () => {
    while (state.status === "running") {
      // oxlint-disable-next-line no-await-in-loop -- each turn continues the conversation
      state = await turn(state);
    }
  };

  const file = async (name: string, options?: FileOptions) => {
    const result = state.results.check as ReaderResult;
    const text = await deps.step(name, "quick", async () =>
      JSON.stringify(
        await deps.file(
          filingOf(await context(), deps.sessionId, result),
          options
        )
      )
    );
    return JSON.parse(text) as FileOutcome;
  };

  try {
    const readable = await deps.step("load", "quick", async () =>
      JSON.stringify((await deps.context()) !== null)
    );
    if (!JSON.parse(readable)) {
      return ended(state, "failed", "the document has no captured body");
    }
    await run();
    if (state.status !== "done") {
      return stopped(state);
    }
    const first = await file("file");
    if (!("conflict" in first)) {
      return filed(state, first);
    }
    const { conflict } = first;
    state = await turn(reopenForConflict(readerSpec, state, conflict));
    await run();
    if (state.status !== "done") {
      return stopped(state);
    }
    const second = await file("file again", {
      acknowledgedClock: conflict.clock,
    });
    return filed(
      state,
      "conflict" in second
        ? await file("file anyway", { acknowledgedClock: ANY_CLOCK })
        : second
    );
  } catch (error) {
    return ended(
      state,
      "failed",
      `stopped: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

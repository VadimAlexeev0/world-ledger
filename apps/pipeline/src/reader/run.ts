import type { Model, Usage } from "@world-ledger/agents/harness/model";
import { advance, newSession } from "@world-ledger/agents/harness/session";
import type {
  AgentSpec,
  RunOptions,
  SessionState,
  TurnRecord,
} from "@world-ledger/agents/harness/session";
import type { ReaderResult } from "@world-ledger/agents/reader/checks";
import type { ReaderContext } from "@world-ledger/agents/reader/ports";
import { readerSpec } from "@world-ledger/agents/reader/spec";
import type {
  FileOptions,
  FileOutcome,
  Filing,
  FilingReceipt,
} from "@world-ledger/store/filing/types";

import { stoppedBy } from "../stopped";
import { reopenForConflict, reopenForInvalid } from "./reopen";
import { applySessionDelta, sessionDelta } from "./session-delta";
import type { SessionDelta } from "./session-delta";

// A reader session as durable steps (ARCHITECTURE.md §1.4, §6): one model turn per step, each
// returning only what its turn changed, then the filing through the Ledger writer. When the writer
// refuses a filing, the session gets one more turn: once for a freshness conflict, once for an
// invalid filing. Runtime-free: the Workflow supplies real steps and bindings, a test functions.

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
  // The playground and trials only: other prompts, other models by phase.
  spec?: AgentSpec<ReaderContext>;
  options?: RunOptions;
}

export interface ReaderEnding {
  state: SessionState;
  status: "done" | "skipped" | "failed";
  outcome: string;
  // A refusal or moderation stop, which is final.
  refused: boolean;
  receipt: FilingReceipt | null;
}

// A clock no ledger reaches: the filing past the last conflict turn writes regardless.
const ANY_CLOCK = Number.MAX_SAFE_INTEGER;
// How many times a session is shown events filed while it worked before it files regardless.
// Sessions filing at once can overtake each other more than once: in a trial of 17 documents six
// at a time, two background events were filed twice past a single turn (FINDINGS.md §4). A turn
// costs a little; a duplicate costs an editor's merge, or stays.
export const CONFLICT_TURNS = 3;
// An invalid filing, each conflict, a last filing past the conflicts, and the one that lands.
const MAX_FILINGS = CONFLICT_TURNS + 3;
const SHOWN_ERRORS = 3;

// How a session continues from the state it stopped in, inside its next turn's step.
type Reopen = (
  ctx: ReaderContext,
  at: SessionState
) => SessionState | Promise<SessionState>;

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
  return ended(state, "failed", "the writer kept refusing the filing");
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

  const spec = deps.spec ?? readerSpec;
  /** One model turn, from the saved state or from it reopened, saved as its change from the saved state. */
  const turn = async (reopen?: Reopen) => {
    turns += 1;
    const base = state;
    const text = await deps.step(`turn ${turns}`, "turn", async () => {
      const ctx = await context();
      const from = reopen ? await reopen(ctx, base) : base;
      const next = await advance(spec, from, ctx, deps.model, deps.options);
      if (next.turn) {
        await deps.record(next.turn, next.state.usage);
      }
      return JSON.stringify(sessionDelta(base, next.state));
    });
    state = applySessionDelta(base, JSON.parse(text) as SessionDelta);
  };

  /** Turns until the session stops, the first from a reopening when there is one. */
  const run = async (reopen?: Reopen) => {
    if (reopen) {
      await turn(reopen);
    }
    while (state.status === "running") {
      // oxlint-disable-next-line no-await-in-loop -- each turn continues the conversation
      await turn();
    }
  };

  const file = async (attempt: number, acknowledgedClock?: number) => {
    const result = state.results.check as ReaderResult;
    const options =
      acknowledgedClock === undefined ? undefined : { acknowledgedClock };
    const text = await deps.step(
      attempt === 1 ? "file" : `file ${attempt}`,
      "quick",
      async () =>
        JSON.stringify(
          await deps.file(
            filingOf(await context(), deps.sessionId, result),
            options
          )
        )
    );
    return JSON.parse(text) as FileOutcome;
  };

  /** Files the result; an invalid filing gets one more turn, a conflict up to CONFLICT_TURNS. */
  const settle = async (): Promise<ReaderEnding> => {
    let acknowledged: number | undefined;
    const reopened = { invalid: false, conflicts: 0 };
    for (let attempt = 1; attempt <= MAX_FILINGS; attempt += 1) {
      // oxlint-disable-next-line no-await-in-loop -- each filing follows the turn that answered the last
      const outcome = await file(attempt, acknowledged);
      if ("receipt" in outcome || ("invalid" in outcome && reopened.invalid)) {
        return filed(state, outcome);
      }
      if ("invalid" in outcome) {
        reopened.invalid = true;
        // oxlint-disable-next-line no-await-in-loop -- the session answers before it files again
        await run(async (ctx, at) => {
          const { read } = at.results.check as ReaderResult;
          const current = await ctx.ports.candidates(read, ctx.doc);
          return reopenForInvalid(spec, at, outcome, current);
        });
      } else if (reopened.conflicts >= CONFLICT_TURNS) {
        acknowledged = ANY_CLOCK;
        continue;
      } else {
        reopened.conflicts += 1;
        acknowledged = outcome.conflict.clock;
        // oxlint-disable-next-line no-await-in-loop -- the session answers before it files again
        await run((_ctx, at) => reopenForConflict(spec, at, outcome.conflict));
      }
      if (state.status !== "done") {
        return stopped(state);
      }
    }
    return ended(state, "failed", "the writer kept refusing the filing");
  };

  try {
    const readable = await deps.step("load", "quick", async () =>
      JSON.stringify((await deps.context()) !== null)
    );
    if (!JSON.parse(readable)) {
      return ended(state, "failed", "the document has no captured body");
    }
    await run();
    return state.status === "done" ? await settle() : stopped(state);
  } catch (error) {
    return ended(state, "failed", stoppedBy(error));
  }
};

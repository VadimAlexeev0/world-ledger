import type { EditorResult } from "@world-ledger/agent/editor/checks";
import { storyContext } from "@world-ledger/agent/editor/ports";
import type {
  EditorPorts,
  StoryContext,
} from "@world-ledger/agent/editor/ports";
import { storyEditorSpec } from "@world-ledger/agent/editor/spec";
import type { Model, Usage } from "@world-ledger/agent/model";
import { advance, newSession } from "@world-ledger/agent/session";
import type {
  AgentSpec,
  RunOptions,
  SessionState,
  TurnRecord,
} from "@world-ledger/agent/session";
import type { StoryView } from "@world-ledger/ledger/contracts/story";
import { storyEditOf } from "@world-ledger/store/editing/edit-of";
import type {
  EditOutcome,
  EditReceipt,
  StoryEdit,
} from "@world-ledger/store/editing/types";

import type { StepRunner } from "../reader/run";
import { applySessionDelta, sessionDelta } from "../reader/session-delta";
import type { SessionDelta } from "../reader/session-delta";

// A story editor session as durable steps (ARCHITECTURE.md §1.4, §6): the story loaded once, so
// every replay checks against what the model was shown; one model turn per step, each returning
// only what its turn changed; then the edition through the Ledger writer. Runtime-free: the
// Workflow supplies real steps and bindings, a trial or test plain functions.

export interface EditorDeps {
  sessionId: string;
  revision: number;
  step: StepRunner;
  // The story as the editor sees it, or null when it is gone.
  load: () => Promise<StoryView | null>;
  ports: EditorPorts;
  model: Model;
  // The Ledger writer's edit call.
  edit: (edit: StoryEdit) => Promise<EditOutcome>;
  // Records one model turn and the session's totals.
  record: (turn: TurnRecord, totals: Usage) => Promise<void>;
  // Trials only: another spec or other tiers.
  spec?: AgentSpec<StoryContext>;
  options?: RunOptions;
  // Trials only: start from a saved state (another session's after its judge phase), and see each
  // state as the session moves.
  initial?: () => SessionState | null;
  onState?: (state: SessionState) => void;
}

export interface EditorEnding {
  state: SessionState;
  status: "done" | "failed";
  outcome: string;
  // A refusal or moderation stop, which is final.
  refused: boolean;
  receipt: EditReceipt | null;
  edit: StoryEdit | null;
}

const ended = (
  state: SessionState,
  status: EditorEnding["status"],
  outcome: string,
  extra: Partial<Pick<EditorEnding, "receipt" | "edit">> = {}
): EditorEnding => ({
  state,
  status,
  outcome,
  refused: outcome.startsWith("refused"),
  receipt: extra.receipt ?? null,
  edit: extra.edit ?? null,
});

export const runEditor = async (deps: EditorDeps): Promise<EditorEnding> => {
  const spec = deps.spec ?? storyEditorSpec;
  let state = deps.initial?.() ?? newSession(deps.sessionId);
  let turns = 0;
  try {
    const text = await deps.step("load", "quick", async () =>
      JSON.stringify(await deps.load())
    );
    const view = JSON.parse(text) as StoryView | null;
    if (!view) {
      return ended(state, "failed", "the story is no longer in the ledger");
    }
    const ctx = storyContext(view, deps.ports);
    while (state.status === "running") {
      turns += 1;
      const base = state;
      // oxlint-disable-next-line no-await-in-loop -- each turn continues the conversation
      const delta = await deps.step(`turn ${turns}`, "turn", async () => {
        const next = await advance(spec, base, ctx, deps.model, deps.options);
        if (next.turn) {
          await deps.record(next.turn, next.state.usage);
        }
        return JSON.stringify(sessionDelta(base, next.state));
      });
      state = applySessionDelta(base, JSON.parse(delta) as SessionDelta);
      deps.onState?.(state);
    }
    if (state.status !== "done") {
      return ended(state, "failed", state.outcome ?? "the session failed");
    }
    const edit = storyEditOf(
      view,
      deps.sessionId,
      deps.revision,
      state.results.check as EditorResult
    );
    const written = JSON.parse(
      await deps.step("edit", "quick", async () =>
        JSON.stringify(await deps.edit(edit))
      )
    ) as EditOutcome;
    if ("invalid" in written) {
      return ended(
        state,
        "failed",
        `the edit no longer holds: ${written.invalid.join("; ")}`,
        { edit }
      );
    }
    const notes =
      written.receipt.notes.length > 0
        ? `; ${written.receipt.notes.join("; ")}`
        : "";
    return ended(
      state,
      "done",
      `edition ${deps.revision} at clock ${written.receipt.seq}${notes}`,
      { receipt: written.receipt, edit }
    );
  } catch (error) {
    return ended(
      state,
      "failed",
      `stopped: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

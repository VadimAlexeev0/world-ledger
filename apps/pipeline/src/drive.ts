import type { Model, Usage } from "@world-ledger/agents/harness/model";
import { advance, newSession } from "@world-ledger/agents/harness/session";
import type {
  AgentSpec,
  SessionState,
} from "@world-ledger/agents/harness/session";

import type { StepRunner } from "./reader/run";
import { applySessionDelta, sessionDelta } from "./reader/session-delta";
import type { SessionDelta } from "./reader/session-delta";

// A tier-1 session driven turn by turn inside a Workflow, each turn its own step, as the
// advisor's and the teacher's sessions are: a replay rebuilds the state from the steps' deltas.

/** Runs a session to its end, recording the running totals after each turn. */
export const drive = async <Ctx>(
  step: StepRunner,
  sessionId: string,
  spec: AgentSpec<Ctx>,
  ctx: Ctx,
  model: Model,
  record: (totals: Usage) => Promise<void>
): Promise<SessionState> => {
  let state = newSession(sessionId);
  let turns = 0;
  while (state.status === "running") {
    turns += 1;
    const base = state;
    // oxlint-disable-next-line no-await-in-loop -- each turn continues the conversation
    const delta = await step(`turn ${turns}`, "turn", async () => {
      const next = await advance(spec, base, ctx, model);
      if (next.turn) {
        await record(next.state.usage);
      }
      return JSON.stringify(sessionDelta(base, next.state));
    });
    state = applySessionDelta(base, JSON.parse(delta) as SessionDelta);
  }
  return state;
};

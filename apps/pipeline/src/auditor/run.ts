import { sampleContext, sampleSpec } from "@world-ledger/agent/auditor/sample";
import { auditorSpec } from "@world-ledger/agent/auditor/spec";
import { storyContext } from "@world-ledger/agent/editor/ports";
import type {
  EditorPorts,
  StoryContext,
} from "@world-ledger/agent/editor/ports";
import type { Model, Usage } from "@world-ledger/agent/model";
import { advance, newSession } from "@world-ledger/agent/session";
import type {
  AgentSpec,
  SessionState,
  TurnRecord,
} from "@world-ledger/agent/session";
import type { ResolvedAudit } from "@world-ledger/ledger/contracts/audit";
import {
  sampleClaims,
  scoreSample,
} from "@world-ledger/ledger/contracts/audit-sample";
import type { SampleScore } from "@world-ledger/ledger/contracts/audit-sample";
import type { JudgeResult } from "@world-ledger/ledger/contracts/check-judge";
import type { StoryView } from "@world-ledger/ledger/contracts/story";
import type {
  AuditOutcome,
  AuditReceipt,
  AuditWrite,
} from "@world-ledger/store/audit/apply";

import type { StepRunner } from "../reader/run";
import { applySessionDelta, sessionDelta } from "../reader/session-delta";
import type { SessionDelta } from "../reader/session-delta";

// The auditor's sessions as durable steps (ARCHITECTURE.md §6), runtime-free like the editors':
// the story loaded once in a step, one model turn per step, then the findings through the Ledger
// writer's audit call, or the sample's score. The Workflow supplies real steps, a trial plain ones.

interface Common {
  sessionId: string;
  step: StepRunner;
  load: () => Promise<StoryView | null>;
  ports: EditorPorts;
  model: Model;
  record: (turn: TurnRecord, totals: Usage) => Promise<void>;
}

export interface AuditDeps extends Common {
  storyId: string;
  // The Ledger writer's audit call.
  audit: (write: AuditWrite) => Promise<AuditOutcome>;
}

export interface AuditEnding {
  state: SessionState;
  status: "done" | "failed";
  outcome: string;
  receipt: AuditReceipt | null;
  result: ResolvedAudit | null;
}

export interface SampleDeps extends Common {
  size: number;
  // Seeds the choice of claims, so a replay samples the same.
  seed: number;
}

export interface SampleEnding {
  state: SessionState;
  status: "done" | "skipped" | "failed";
  outcome: string;
  sample: string[];
  score: SampleScore | null;
}

const loaded = async (deps: Common): Promise<StoryView | null> =>
  JSON.parse(
    await deps.step("load", "quick", async () =>
      JSON.stringify(await deps.load())
    )
  ) as StoryView | null;

/** One session to its end, a step per turn. */
const drive = async (
  deps: Common,
  spec: AgentSpec<StoryContext>,
  ctx: StoryContext
): Promise<SessionState> => {
  let state = newSession(deps.sessionId);
  let turns = 0;
  while (state.status === "running") {
    turns += 1;
    const base = state;
    // oxlint-disable-next-line no-await-in-loop -- each turn continues the conversation
    const delta = await deps.step(`turn ${turns}`, "turn", async () => {
      const next = await advance(spec, base, ctx, deps.model);
      if (next.turn) {
        await deps.record(next.turn, next.state.usage);
      }
      return JSON.stringify(sessionDelta(base, next.state));
    });
    state = applySessionDelta(base, JSON.parse(delta) as SessionDelta);
  }
  return state;
};

const stopped = (error: unknown) =>
  `stopped: ${error instanceof Error ? error.message : String(error)}`;

export const runAudit = async (deps: AuditDeps): Promise<AuditEnding> => {
  let state = newSession(deps.sessionId);
  const end = (
    status: AuditEnding["status"],
    outcome: string,
    extra: Partial<Pick<AuditEnding, "receipt" | "result">> = {}
  ): AuditEnding => ({
    state,
    status,
    outcome,
    receipt: null,
    result: null,
    ...extra,
  });
  try {
    const view = await loaded(deps);
    if (!view) {
      return end("failed", "the story is no longer in the ledger");
    }
    state = await drive(deps, auditorSpec, storyContext(view, deps.ports));
    if (state.status !== "done") {
      return end("failed", state.outcome ?? "the session failed");
    }
    const result = state.results.check as ResolvedAudit;
    const written = JSON.parse(
      await deps.step("audit", "quick", async () =>
        JSON.stringify(
          await deps.audit({
            sessionId: deps.sessionId,
            storyId: deps.storyId,
            findings: result.findings,
          })
        )
      )
    ) as AuditOutcome;
    if ("invalid" in written) {
      return end(
        "failed",
        `the audit no longer holds: ${written.invalid.join("; ")}`,
        {
          result,
        }
      );
    }
    const { applied, proposed, seq } = written.receipt;
    return end(
      "done",
      `${result.findings.length} findings: ${applied} applied, ${proposed} proposed, at clock ${seq}`,
      { receipt: written.receipt, result }
    );
  } catch (error) {
    return end("failed", stopped(error));
  }
};

export const runSample = async (deps: SampleDeps): Promise<SampleEnding> => {
  let state = newSession(deps.sessionId);
  let sample: string[] = [];
  const end = (
    status: SampleEnding["status"],
    outcome: string,
    score: SampleScore | null = null
  ): SampleEnding => ({ state, status, outcome, sample, score });
  try {
    const view = await loaded(deps);
    if (!view) {
      return end("failed", "the story is no longer in the ledger");
    }
    sample = sampleClaims(view, deps.size, deps.seed);
    if (sample.length === 0) {
      return end("skipped", "the story has no judged claims to sample");
    }
    state = await drive(
      deps,
      sampleSpec,
      sampleContext(view, deps.ports, sample)
    );
    if (state.status !== "done") {
      return end("failed", state.outcome ?? "the session failed");
    }
    const score = scoreSample(view, sample, state.results.judge as JudgeResult);
    return end(
      "done",
      `${score.agreed} of ${score.claims} labels agreed (${Math.round(score.rate * 100)}%)`,
      score
    );
  } catch (error) {
    return end("failed", stopped(error));
  }
};

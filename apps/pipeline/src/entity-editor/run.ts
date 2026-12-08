import type { EntityEditorResult } from "@world-ledger/agents/entity-editor/checks";
import type {
  EntityEditorContext,
  EntityEditorPorts,
} from "@world-ledger/agents/entity-editor/ports";
import { entityEditorSpec } from "@world-ledger/agents/entity-editor/spec";
import type { Model, Usage } from "@world-ledger/agents/harness/model";
import { advance, newSession } from "@world-ledger/agents/harness/session";
import type {
  AgentSpec,
  RunOptions,
  SessionState,
  TurnRecord,
} from "@world-ledger/agents/harness/session";
import { emptyUpkeep } from "@world-ledger/domain/contracts/check-upkeep";
import type { WikidataItem } from "@world-ledger/domain/wikidata";
import type { Materiality } from "@world-ledger/store/profile/material";
import type {
  ProfileOutcome,
  ProfileReceipt,
  ProfileWrite,
} from "@world-ledger/store/profile/types";

import type { StepRunner } from "../reader/run";
import { applySessionDelta, sessionDelta } from "../reader/session-delta";
import type { SessionDelta } from "../reader/session-delta";
import { stoppedBy } from "../stopped";

// An entity editor run as durable steps (ARCHITECTURE.md §1.4, §6): code first decides whether the
// entity needs its editor, Wikidata enrichment only, or nothing; an editor session then runs one model
// turn per step, each returning only what its turn changed, and its result goes to the Ledger
// writer's profile call. Runtime-free: the Workflow supplies real steps and bindings, a trial or test
// plain functions.

export interface EntityEditorDeps {
  sessionId: string;
  entityId: string;
  // The revision this run writes: its edition's, and the key of its change row.
  revision: number;
  step: StepRunner;
  ports: () => EntityEditorPorts;
  model: Model;
  materiality: () => Promise<Materiality>;
  // The entity's Wikidata item read afresh, for an enrichment that needs no model.
  enrichment: () => Promise<WikidataItem | null>;
  // Opens the session's row, once a session will run.
  open: () => Promise<void>;
  // The Ledger writer's profile call.
  profile: (write: ProfileWrite) => Promise<ProfileOutcome>;
  record: (turn: TurnRecord, totals: Usage) => Promise<void>;
  // The playground and trials only: other prompts, other models by phase.
  spec?: AgentSpec<EntityEditorContext>;
  options?: RunOptions;
}

export interface EntityEditorEnding {
  mode: Materiality["mode"];
  // Null when no session ran.
  state: SessionState | null;
  status: "done" | "skipped" | "failed";
  outcome: string;
  receipt: ProfileReceipt | null;
  // Whether the self-check changed anything.
  revised: boolean;
}

const writeOf = (
  deps: EntityEditorDeps,
  result: EntityEditorResult
): ProfileWrite => ({
  sessionId: deps.sessionId,
  entityId: deps.entityId,
  revision: deps.revision,
  upkeep: result.upkeep,
  description: result.description,
  edition: result.edition,
  item: result.item,
});

const outcomeOf = (outcome: ProfileOutcome, notes: string[] = []): string => {
  if ("invalid" in outcome) {
    return `the writer refused it: ${outcome.invalid.join("; ")}`;
  }
  const { receipt } = outcome;
  const all = [...notes, ...receipt.notes];
  return `written at clock ${receipt.seq}${receipt.mergedInto ? `, merged into ${receipt.mergedInto}` : ""}${all.length > 0 ? `; ${all.join("; ")}` : ""}`;
};

export const runEntityEditor = async (
  deps: EntityEditorDeps
): Promise<EntityEditorEnding> => {
  let state = newSession(deps.sessionId);
  let turns = 0;
  let mode: Materiality["mode"] = "skip";

  const write = async (name: string, profile: ProfileWrite) => {
    const text = await deps.step(name, "quick", async () =>
      JSON.stringify(await deps.profile(profile))
    );
    return JSON.parse(text) as ProfileOutcome;
  };

  const turn = async () => {
    turns += 1;
    const base = state;
    const text = await deps.step(`turn ${turns}`, "turn", async () => {
      const next = await advance(
        deps.spec ?? entityEditorSpec,
        base,
        { entityId: deps.entityId, ports: deps.ports() },
        deps.model,
        deps.options
      );
      if (next.turn) {
        await deps.record(next.turn, next.state.usage);
      }
      return JSON.stringify(sessionDelta(base, next.state));
    });
    state = applySessionDelta(base, JSON.parse(text) as SessionDelta);
  };

  const enrich = async (): Promise<EntityEditorEnding> => {
    const text = await deps.step("enrich", "quick", async () =>
      JSON.stringify(await deps.enrichment())
    );
    const item = JSON.parse(text) as WikidataItem | null;
    if (!item) {
      return {
        mode,
        state: null,
        status: "skipped",
        outcome: "Wikidata has no item for it",
        receipt: null,
        revised: false,
      };
    }
    const outcome = await write("write", {
      sessionId: "code",
      entityId: deps.entityId,
      revision: deps.revision,
      upkeep: emptyUpkeep(),
      description: null,
      edition: null,
      item,
    });
    return {
      mode,
      state: null,
      status: "receipt" in outcome ? "done" : "failed",
      outcome: `enriched from Wikidata: ${outcomeOf(outcome)}`,
      receipt: "receipt" in outcome ? outcome.receipt : null,
      revised: false,
    };
  };

  const edit = async (): Promise<EntityEditorEnding> => {
    await deps.step("open", "quick", async () => {
      await deps.open();
      return deps.sessionId;
    });
    while (state.status === "running") {
      // oxlint-disable-next-line no-await-in-loop -- each turn continues the conversation
      await turn();
    }
    if (state.status !== "done") {
      return {
        mode,
        state,
        status: "failed",
        outcome: state.outcome ?? "the session failed",
        receipt: null,
        revised: false,
      };
    }
    const result = state.results.check as EntityEditorResult;
    const outcome = await write("write", writeOf(deps, result));
    return {
      mode,
      state,
      status: "receipt" in outcome ? "done" : "failed",
      outcome: outcomeOf(outcome, result.notes),
      receipt: "receipt" in outcome ? outcome.receipt : null,
      revised: result.revised !== null,
    };
  };

  try {
    const planned = await deps.step("plan", "quick", async () =>
      JSON.stringify(await deps.materiality())
    );
    const materiality = JSON.parse(planned) as Materiality;
    ({ mode } = materiality);
    if (mode === "skip") {
      return {
        mode,
        state: null,
        status: "skipped",
        outcome: materiality.reason,
        receipt: null,
        revised: false,
      };
    }
    return mode === "enrich" ? await enrich() : await edit();
  } catch (error) {
    return {
      mode,
      state: turns > 0 ? state : null,
      status: "failed",
      outcome: stoppedBy(error),
      receipt: null,
      revised: false,
    };
  }
};

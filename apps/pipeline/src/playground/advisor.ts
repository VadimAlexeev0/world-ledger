import { AGENT_NAMES } from "@world-ledger/agents/advisor/view";
import { createDb } from "@world-ledger/db";
import {
  closeAdvisorRun,
  openAdvisorRun,
  updateAdvisor,
} from "@world-ledger/store/playground/advisor";
import { WorkflowEntrypoint } from "cloudflare:workers";
import type {
  WorkflowEvent,
  WorkflowStep,
  WorkflowStepConfig,
} from "cloudflare:workers";

import { EUROPE } from "../placement";
import { loadChoices } from "../reader/context";
import type { AdvisorRunParams } from "../rpc";
import { stoppedBy } from "../stopped";
import { Advising, loadBase, stoppedByOwner } from "./advising";
import type { Base } from "./advising";

// The AdvisorRun Workflow (playground.md §3.4): what it starts from loaded, a playground run of
// its own opened for its rounds' columns, then its rounds (advising.ts) until one ends it.

const QUICK: WorkflowStepConfig = {
  retries: { limit: 5, delay: "5 seconds", backoff: "exponential" },
  timeout: "2 minutes",
};
const SEED: WorkflowStepConfig = {
  retries: { limit: 2, delay: "10 seconds", backoff: "exponential" },
  timeout: "10 minutes",
};

export class AdvisorRun extends WorkflowEntrypoint<Env, AdvisorRunParams> {
  async run(
    event: Readonly<WorkflowEvent<AdvisorRunParams>>,
    step: WorkflowStep
  ): Promise<string> {
    const { advisorId } = event.payload;
    const db = createDb(this.env);
    const loaded = JSON.parse(
      await step.do("load", QUICK, async () =>
        JSON.stringify(await loadBase(db, this.env.DOCUMENTS, advisorId))
      )
    ) as Base | { refused: string };
    if ("refused" in loaded) {
      await step.do("refused", QUICK, async () => {
        await updateAdvisor(db, advisorId, {
          status: "failed",
          outcome: loaded.refused,
          endedAt: new Date(),
        });
        return loaded.refused;
      });
      return loaded.refused;
    }
    const base = loaded;
    let advising: Advising | null = null;
    let opened: string | null = null;
    try {
      const runId = await step.do("open run", QUICK, () =>
        openAdvisorRun(db, advisorId, {
          subject: base.subject,
          snapshotId: base.snapshotId,
          // The goal, its rounds and their verdicts show in the advisor's panel above the columns.
          note: `The advisor's rounds, tuning ${AGENT_NAMES[base.agent]}.`,
        })
      );
      opened = runId;
      // The ledger the tuned agent saw, for the advisor's own lookups.
      await step.do("seed ledger", SEED, async () => {
        const report = await this.env.SCRATCH_LEDGER.getByName(
          advisorId,
          EUROPE
        ).seed(base.filing?.snapshotId ?? base.snapshotId);
        return report.tables;
      });
      const current = new Advising(
        this.env,
        step,
        advisorId,
        base,
        runId,
        await loadChoices(createDb(this.env))
      );
      advising = current;
      let ended: string | null = null;
      for (let n = 1; n <= base.maxRounds && ended === null; n += 1) {
        // oxlint-disable-next-line no-await-in-loop -- rounds run one after another
        ended = await current.round(n);
      }
      const outcome = current.outcome(ended);
      // A goal whose premise does not hold is a finding, not a failure.
      const allFailed =
        current.rounds.length > 0 &&
        current.rounds.every((r) => r.failed && r.premiseHolds !== false);
      await step.do("end", QUICK, async () => {
        await closeAdvisorRun(db, runId);
        await current.save({
          status: allFailed && !stoppedByOwner(ended) ? "failed" : "done",
          outcome,
          endedAt: new Date(),
        });
        return outcome;
      });
      return outcome;
    } catch (error) {
      const outcome = stoppedBy(error);
      const last = advising;
      const run = opened;
      await step.do("failed", QUICK, async () => {
        if (run) {
          await closeAdvisorRun(db, run);
        }
        const patch = {
          status: "failed" as const,
          outcome,
          endedAt: new Date(),
        };
        await (last ? last.save(patch) : updateAdvisor(db, advisorId, patch));
        return outcome;
      });
      return outcome;
    }
  }
}

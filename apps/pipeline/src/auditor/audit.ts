import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import {
  AUDIT_SAMPLE,
  AUDIT_SINCE,
  AUDIT_SYMMETRY,
  readSetting,
  writeSetting,
} from "@world-ledger/db/settings";
import { addTallies } from "@world-ledger/domain/contracts/audit-sample";
import type { SymmetryTally } from "@world-ledger/domain/contracts/audit-sample";
import { editorPorts } from "@world-ledger/store/editing/ports";
import { loadStoryView } from "@world-ledger/store/editing/view";
import {
  closeSession,
  openEditorSession,
  recordTurn,
} from "@world-ledger/store/sessions";
import { WorkflowEntrypoint } from "cloudflare:workers";
import type {
  WorkflowEvent,
  WorkflowStep,
  WorkflowStepConfig,
} from "cloudflare:workers";
import { sql } from "drizzle-orm";

import { EUROPE } from "../placement";
import { loadChoices, readerModel } from "../reader/context";
import { sessionIdOf, transcriptKey } from "../reader/read-document";
import type { StepKind } from "../reader/run";
import { bucketStore, spilling } from "../reader/spill";
import type { AuditParams } from "../rpc";
import { runAudit, runSample } from "./run";
import type { AuditEnding, SampleEnding } from "./run";

// The Audit Workflow (architecture.md §6), started by the owner on tier 1. Modes: one story; every
// story edited since the last "since" audit, newest first and capped; or a blind sample of judged
// claims, whose score the console shows. Each story is its own session, its model turns steps; the
// findings go through the Ledger writer's audit call.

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

// How many stories one "since" audit reads: tier 1 costs about $0.1–0.4 a story.
export const MAX_SINCE_STORIES = 8;
// A sample needs judged claims to score.
const MIN_JUDGED = 5;
const DEFAULT_SAMPLE = 20;

interface Picked {
  stories: string[];
  // The ledger clock when the stories were picked: the next "since" audit starts after it.
  clock: number;
}

const pick = async (db: Database, params: AuditParams): Promise<Picked> => {
  const row = await db.get<{ clock: number }>(
    sql`select coalesce(max(seq), 0) as clock from change`
  );
  const clock = row?.clock ?? 0;
  if (params.mode === "story") {
    return { stories: params.storyId ? [params.storyId] : [], clock };
  }
  if (params.mode === "sample") {
    // A story one document carries has every label set by rule, so stories more than one
    // document carries come first: there the editor's judgement decides.
    const rows = await db.all<{ id: string }>(sql`
      select e.story_id as id from claim c join event e on e.id = c.event_id
      join story s on s.id = e.story_id
      join assertion a on a.claim_id = c.id
      where c.label is not null and c.merged_into is null and s.merged_into is null
      group by e.story_id having count(distinct c.id) >= ${MIN_JUDGED}
      order by count(distinct a.document_id) > 1 desc, random() limit 1`);
    return { stories: rows.map((r) => r.id), clock };
  }
  const since = Number((await readSetting(db, AUDIT_SINCE)) ?? 0);
  const rows = await db.all<{ id: string }>(sql`
    select j.value as id from change c, json_each(c.touched, '$.story') j
    join story s on s.id = j.value
    where c.seq > ${since} and c.kind = 'edit' and s.merged_into is null
    group by j.value order by max(c.seq) desc limit ${MAX_SINCE_STORIES}`);
  return { stories: rows.map((r) => r.id), clock };
};

// The sessions last added to the symmetry tally, so a step that runs again adds nothing twice.
const COUNTED = 100;

interface StoredSymmetry {
  tally: SymmetryTally;
  counted: string[];
}

/** A sample's claims added to the running tally by bloc, once per session. */
const addToSymmetry = async (
  db: Database,
  sessionId: string,
  byBloc: SymmetryTally
) => {
  const text = await readSetting(db, AUDIT_SYMMETRY);
  const stored: StoredSymmetry = text
    ? (JSON.parse(text) as StoredSymmetry)
    : { tally: {}, counted: [] };
  if (stored.counted.includes(sessionId)) {
    return;
  }
  await writeSetting(
    db,
    AUDIT_SYMMETRY,
    JSON.stringify({
      tally: addTallies(stored.tally, byBloc),
      counted: [...stored.counted, sessionId].slice(-COUNTED),
    })
  );
};

export class Audit extends WorkflowEntrypoint<Env, AuditParams> {
  async run(
    event: Readonly<WorkflowEvent<AuditParams>>,
    step: WorkflowStep
  ): Promise<string> {
    const params = event.payload;
    const db = createDb(this.env);
    const ledger = this.env.LEDGER.getByName("global", EUROPE);
    const model = readerModel(this.env, await loadChoices(db));
    const picked = JSON.parse(
      await step.do("pick", QUICK, async () =>
        JSON.stringify(await pick(db, params))
      )
    ) as Picked;
    const outcomes: string[] = [];
    for (const [i, storyId] of picked.stories.entries()) {
      const sessionId = `${sessionIdOf(event.instanceId, event.timestamp)}${i}`;
      // oxlint-disable-next-line no-await-in-loop -- one story at a time, each a session of its own
      await step.do(`open ${i}`, QUICK, async () => {
        await openEditorSession(db, {
          id: sessionId,
          agent: "auditor",
          subjectKind: "story",
          subjectId: storyId,
        });
        return sessionId;
      });
      const common = {
        sessionId,
        // A step's output past the step limit (a long story's view) is kept in R2.
        step: spilling(
          (name: string, kind: StepKind, work: () => Promise<string>) =>
            step.do(`${i} ${name}`, CONFIG[kind], work),
          bucketStore(this.env.DOCUMENTS),
          `sessions/${sessionId}/steps`
        ),
        load: () => loadStoryView(db, storyId),
        ports: editorPorts(db),
        model,
        record: (
          turn: Parameters<typeof recordTurn>[2],
          totals: Parameters<typeof recordTurn>[3]
        ) => recordTurn(db, sessionId, turn, totals),
      };
      const ending =
        params.mode === "sample"
          ? // oxlint-disable-next-line no-await-in-loop -- one story at a time
            await runSample({
              ...common,
              size: params.size ?? DEFAULT_SAMPLE,
              seed: event.timestamp.getTime() + i,
            })
          : // oxlint-disable-next-line no-await-in-loop -- one story at a time
            await runAudit({
              ...common,
              storyId,
              audit: (write) => ledger.audit(write),
            });
      // oxlint-disable-next-line no-await-in-loop -- each story's end is its own step
      await step.do(`end ${i}`, QUICK, async () => {
        await this.end(storyId, sessionId, ending);
        return ending.status;
      });
      outcomes.push(`${storyId}: ${ending.outcome}`);
    }
    if (params.mode === "since") {
      await step.do("mark", QUICK, async () => {
        await writeSetting(db, AUDIT_SINCE, String(picked.clock));
        return picked.clock;
      });
    }
    return outcomes.length > 0 ? outcomes.join("\n") : "nothing to audit";
  }

  /** The transcript to R2, the sample's score kept for the console, and the session closed. */
  private async end(
    storyId: string,
    sessionId: string,
    ending: AuditEnding | SampleEnding
  ): Promise<void> {
    const db = createDb(this.env);
    const key = transcriptKey(sessionId);
    const { state } = ending;
    await this.env.DOCUMENTS.put(
      key,
      JSON.stringify({
        sessionId,
        storyId,
        status: ending.status,
        outcome: ending.outcome,
        result: "result" in ending ? ending.result : ending.score,
        usage: state.usage,
        messages: [...state.archive, ...state.messages],
      }),
      { httpMetadata: { contentType: "application/json" } }
    );
    if ("score" in ending && ending.score) {
      await writeSetting(
        db,
        AUDIT_SAMPLE,
        JSON.stringify({
          at: Date.now(),
          storyId,
          sessionId,
          score: ending.score,
        })
      );
    }
    await closeSession(db, sessionId, {
      status: ending.status,
      outcome: ending.outcome,
      revised: false,
      changes: 0,
      transcriptKey: key,
    });
    if ("score" in ending && ending.score) {
      await addToSymmetry(db, sessionId, ending.score.byBloc);
    }
  }
}

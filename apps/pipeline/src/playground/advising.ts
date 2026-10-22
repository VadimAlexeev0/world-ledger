import type {
  Proposal,
  Judgement,
  AdvisorContext,
  Which,
} from "@world-ledger/agent/advisor/spec";
import {
  advisorJudgeSpec,
  advisorProposeSpec,
} from "@world-ledger/agent/advisor/spec";
import {
  AGENT_NAMES,
  SESSION_AGENT,
  openingOf,
  renderOutputs,
  renderTranscript,
} from "@world-ledger/agent/advisor/view";
import type { Model, Usage } from "@world-ledger/agent/model";
import { advance, newSession } from "@world-ledger/agent/session";
import type { AgentSpec, SessionState } from "@world-ledger/agent/session";
import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import {
  advisorRun,
  playgroundColumn,
  playgroundRun,
  playgroundSession,
} from "@world-ledger/db/schema/playground";
import type { AdvisorRound } from "@world-ledger/db/schema/playground";
import { newId } from "@world-ledger/ledger/ids";
import {
  addColumn,
  roundConfig,
  updateAdvisor,
} from "@world-ledger/store/playground/advisor";
import {
  SHIPPED_PROMPTS,
  columnConfigSchema,
} from "@world-ledger/store/playground/config";
import type { PlaygroundAgent } from "@world-ledger/store/playground/config";
import { failColumns } from "@world-ledger/store/playground/records";
import type { PlaygroundSubject } from "@world-ledger/store/playground/records";
import {
  revisionToRun,
  saveRevision,
} from "@world-ledger/store/prompts/history";
import { readRecord } from "@world-ledger/store/records";
import { searchLedger } from "@world-ledger/store/search";
import type { WorkflowStep, WorkflowStepConfig } from "cloudflare:workers";
import { and, asc, eq } from "drizzle-orm";

import { EUROPE } from "../placement";
import { loadDocument, readerModel } from "../reader/context";
import type { StepRunner } from "../reader/run";
import { applySessionDelta, sessionDelta } from "../reader/session-delta";
import type { SessionDelta } from "../reader/session-delta";
import { bucketStore, spilling } from "../reader/spill";
import { ADVISOR_WAKE } from "./advisor-wake";
import { scratchD1 } from "./scratch-d1";
import { filedSnapshotId, manifestKey } from "./snapshot";

// The advisor's rounds (PLAYGROUND-PLAN.md §3.4): on tier 1, it tunes one agent's prompt toward the owner's
// goal, starting from a finished column. Each round it proposes exact edits, which are saved as a
// prompt version; a column runs the edited agent, and only what it needs, on the same snapshot; then
// it judges the column against the best so far. It stops at its last round, when the goal is met,
// or when the owner stops it, and ends with the best version, why, what it tried and what it cost.

const TURN: WorkflowStepConfig = {
  retries: { limit: 3, delay: "30 seconds", backoff: "exponential" },
  timeout: "15 minutes",
};
const QUICK: WorkflowStepConfig = {
  retries: { limit: 5, delay: "5 seconds", backoff: "exponential" },
  timeout: "2 minutes",
};
// How long one wait for a column lasts before the advisor looks for itself, and how many it makes:
// a column of the whole chain takes a few minutes, a busy one under an hour.
const WAIT = "10 minutes";
const MAX_WAITS = 9;

export interface Base {
  goal: string;
  agent: PlaygroundAgent;
  maxRounds: number;
  subject: PlaygroundSubject;
  snapshotId: string;
  columnId: string;
  config: unknown;
  // The parts the base column's agent ran with: its revision's, with the column's own over them.
  parts: Record<string, string>;
  // That revision, and its label ("reader r3"); null for a column from before version control.
  revision: string | null;
  label: string;
  // The kept filing an editor's rounds start from, and what it touched.
  filing: { snapshotId: string; story: string[]; entity: string[] } | null;
}

interface Best {
  versionId: string | null;
  columnId: string;
  name: string;
  parts: Record<string, string>;
  judgement: Judgement | null;
}

const advisorPrefix = (advisorId: string) => `playground/advisor/${advisorId}`;
export const stoppedByOwner = (ended: string | null) =>
  ended?.startsWith("stopped by the owner");

const readJson = async (bucket: R2Bucket, key: string | null) => {
  if (!key) {
    return null;
  }
  const object = await bucket.get(key);
  return object ? ((await object.json()) as unknown) : null;
};

/** The base column's filing an editor's rounds start from, when it was kept. */
const keptFiling = async (
  bucket: R2Bucket,
  agent: PlaygroundAgent,
  subject: PlaygroundSubject,
  columnId: string,
  touched: { story?: string[]; entity?: string[] } | undefined
): Promise<Base["filing"]> => {
  if (agent === "reader" || subject.kind !== "document" || !touched) {
    return null;
  }
  const kept = await bucket.head(manifestKey(filedSnapshotId(columnId)));
  return kept
    ? {
        snapshotId: filedSnapshotId(columnId),
        story: touched.story ?? [],
        entity: touched.entity ?? [],
      }
    : null;
};

/** What the advisor starts from, or why it cannot start. */
export const loadBase = async (
  db: Database,
  bucket: R2Bucket,
  advisorId: string
): Promise<Base | { refused: string }> => {
  const [advisor] = await db
    .select()
    .from(advisorRun)
    .where(eq(advisorRun.id, advisorId));
  if (!advisor) {
    return { refused: "no such advisor run" };
  }
  const [base] = await db
    .select({
      subjectKind: playgroundRun.subjectKind,
      subjectId: playgroundRun.subjectId,
      snapshotId: playgroundRun.snapshotId,
      config: playgroundColumn.config,
      status: playgroundColumn.status,
      outputsKey: playgroundColumn.outputsKey,
    })
    .from(playgroundColumn)
    .innerJoin(playgroundRun, eq(playgroundRun.id, playgroundColumn.runId))
    .where(eq(playgroundColumn.id, advisor.baseColumnId));
  if (!base?.snapshotId || base.status !== "done" || !base.outputsKey) {
    return { refused: "the column it starts from has not finished" };
  }
  const agent = advisor.agent as PlaygroundAgent;
  const config = columnConfigSchema.parse(base.config);
  const outputs = (await readJson(bucket, base.outputsKey)) as {
    receipt?: { touched?: { story?: string[]; entity?: string[] } };
    revisions?: Partial<Record<PlaygroundAgent, string | null>>;
  } | null;
  // The revision the base column ran; a column from before version control ran the code's text.
  const ran = outputs?.revisions?.[agent];
  const revision = ran ? await revisionToRun(db, ran) : null;
  const shipped = SHIPPED_PROMPTS[agent];
  const subject = {
    kind: base.subjectKind,
    id: base.subjectId,
  } as PlaygroundSubject;
  const filing = await keptFiling(
    bucket,
    agent,
    subject,
    advisor.baseColumnId,
    outputs?.receipt?.touched
  );
  return {
    goal: advisor.goal,
    agent,
    maxRounds: advisor.maxRounds,
    subject,
    snapshotId: base.snapshotId,
    columnId: advisor.baseColumnId,
    config,
    parts: {
      ...(revision?.parts ?? shipped.parts),
      ...config[agent].prompts,
    },
    revision: revision?.id ?? null,
    label: revision ? `${agent} r${revision.n}` : shipped.version,
    filing,
  };
};

/** The tuned agent's sessions in a column, in the order they ran. */
const sessionsOf = (db: Database, columnId: string, agent: PlaygroundAgent) =>
  db
    .select({
      name: playgroundSession.subjectName,
      subjectId: playgroundSession.subjectId,
      turns: playgroundSession.turns,
      outcome: playgroundSession.outcome,
      transcriptKey: playgroundSession.transcriptKey,
    })
    .from(playgroundSession)
    .where(
      and(
        eq(playgroundSession.columnId, columnId),
        eq(playgroundSession.agent, SESSION_AGENT[agent])
      )
    )
    .orderBy(asc(playgroundSession.startedAt));

const listSessions = (
  label: string,
  rows: Awaited<ReturnType<typeof sessionsOf>>
) =>
  rows.length === 0
    ? `The ${label} column has no session of this agent.`
    : `Sessions in the ${label} column: ${rows
        .map(
          (r, i) =>
            `${i}: ${r.name ?? r.subjectId}, ${r.turns} turns, ${r.outcome ?? "no outcome"}`
        )
        .join("; ")}.`;

/** What a round's edits changed, for the judge: each part's find and replace. */
const changeOf = (proposal: Proposal) =>
  [
    `${proposal.name}: ${proposal.reason}`,
    ...proposal.edits.map(
      (e) => `In ${e.part}, "${e.find}" became "${e.replace}".`
    ),
  ].join("\n");

const historyOf = (rounds: AdvisorRound[], best: Best) => {
  if (rounds.length === 0) {
    return "";
  }
  const lines = rounds.map((r) => {
    if (r.failed) {
      return `Round ${r.n}: ${r.name ?? "no proposal"}, which failed: ${r.failed}.`;
    }
    return `Round ${r.n}: "${r.name}", ${r.reason} Judged ${r.verdict} (${r.score}/10): ${r.reasons}`;
  });
  return `The rounds so far:\n${lines.join("\n")}\n\nThe best so far is ${best.versionId ? `"${best.name}"` : "the column you started from"}; you edit its prompt.`;
};

/** A session of the advisor's own: one step per turn, its figures to its run after each. */
const drive = async <Ctx>(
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

type ColumnEnd = "done" | "failed" | "stopped" | "timed out";

const emptyRound = (n: number): AdvisorRound => ({
  n,
  versionId: null,
  name: null,
  reason: null,
  diagnosis: null,
  edits: [],
  columnId: null,
  verdict: null,
  score: null,
  goalMet: null,
  reasons: null,
  failed: null,
  sessions: [],
});

/** One advisor run's rounds: its state, rebuilt the same way on every replay from its steps. */
export class Advising {
  readonly rounds: AdvisorRound[] = [];
  cost = 0;
  best: Best;
  private readonly prefix: string;
  private readonly db: Database;
  private readonly bucket: R2Bucket;
  private readonly model: Model;
  // The ledger the tuned agent saw, seeded from the same snapshot as the rounds' columns.
  private readonly ledger: Database;

  private readonly env: Env;
  private readonly step: WorkflowStep;
  private readonly advisorId: string;
  private readonly base: Base;
  private readonly runId: string;

  constructor(
    env: Env,
    step: WorkflowStep,
    advisorId: string,
    base: Base,
    runId: string
  ) {
    this.env = env;
    this.step = step;
    this.advisorId = advisorId;
    this.base = base;
    this.runId = runId;
    this.db = createDb(env);
    this.bucket = env.DOCUMENTS;
    this.model = readerModel(env);
    this.prefix = advisorPrefix(advisorId);
    this.ledger = createDb({
      DB: scratchD1(env.SCRATCH_LEDGER.getByName(advisorId, EUROPE)),
    });
    this.best = {
      versionId: null,
      columnId: base.columnId,
      name: "the column it started from",
      parts: base.parts,
      judgement: null,
    };
  }

  /** The run's figures and rounds so far. */
  save(extra: Parameters<typeof updateAdvisor>[2] = {}) {
    return updateAdvisor(this.db, this.advisorId, {
      rounds: this.rounds,
      costUsd: this.cost,
      bestVersionId: this.best.versionId,
      bestColumnId: this.best.versionId ? this.best.columnId : null,
      ...extra,
    });
  }

  saved(name: string) {
    return this.step.do(name, QUICK, async () => {
      await this.save();
      return true;
    });
  }

  /** The source, read inside a turn's step, so a replay reads it from the turn. */
  private async source() {
    const { base } = this;
    if (base.subject.kind === "document") {
      const doc = await loadDocument(this.db, this.bucket, base.subject.id);
      return doc
        ? `${doc.title ?? ""}\n${doc.source.name}, ${doc.url}\n\n${doc.body}`
        : "The document has no captured body.";
    }
    const [first] = await sessionsOf(this.db, base.columnId, base.agent);
    return (
      openingOf(await readJson(this.bucket, first?.transcriptKey ?? null)) ??
      "No source."
    );
  }

  private async columnOutputs(columnId: string) {
    const [row] = await this.db
      .select({ key: playgroundColumn.outputsKey })
      .from(playgroundColumn)
      .where(eq(playgroundColumn.id, columnId));
    return renderOutputs(
      await readJson(this.bucket, row?.key ?? null),
      this.base.agent
    );
  }

  /** Whether the owner asked it to stop, and the sessions the advisor may read this round. */
  private look(n: number) {
    const { base } = this;
    const bestColumn = this.best.columnId;
    return this.step.do(`round ${n} context`, QUICK, async () => {
      const [advisor] = await this.db
        .select({ stop: advisorRun.stopRequested })
        .from(advisorRun)
        .where(eq(advisorRun.id, this.advisorId));
      const bestRows = await sessionsOf(this.db, bestColumn, base.agent);
      const baseRows = await sessionsOf(this.db, base.columnId, base.agent);
      return {
        stop: advisor?.stop ?? false,
        sessions:
          bestColumn === base.columnId
            ? listSessions("base", baseRows)
            : `${listSessions("best", bestRows)}\n${listSessions("base", baseRows)}`,
        keys: {
          best: bestRows.map((r) => r.transcriptKey),
          base: baseRows.map((r) => r.transcriptKey),
        },
      };
    });
  }

  private contextOf(
    n: number,
    look: Awaited<ReturnType<Advising["look"]>>
  ): AdvisorContext {
    const { base } = this;
    const bestColumn = this.best.columnId;
    return {
      goal: base.goal,
      agentName: AGENT_NAMES[base.agent],
      round: n,
      maxRounds: base.maxRounds,
      history: historyOf(this.rounds, this.best),
      parts: this.best.parts,
      shippedVersion: base.label,
      sessions: look.sessions,
      source: () => this.source(),
      searchLedger: async (query) => {
        const found = await searchLedger(this.ledger, query);
        return found.text;
      },
      readRecord: async (id) => {
        const record = await readRecord(this.ledger, id);
        return record.text;
      },
      outputs: (which: Which) =>
        this.columnOutputs(which === "best" ? bestColumn : base.columnId),
      transcript: async (which, index, from, to) => {
        const key = look.keys[which][index];
        return key
          ? renderTranscript(await readJson(this.bucket, key), from, to)
          : `No session ${index} in the ${which} column.`;
      },
    };
  }

  /** One of the advisor's sessions, its transcript to R2, its figures to the round. */
  private async session(
    round: AdvisorRound,
    role: "propose" | "judge",
    spec: AgentSpec<AdvisorContext>,
    ctx: AdvisorContext
  ) {
    const { step, bucket } = this;
    const label = `round ${round.n} ${role}`;
    const sessionId = await step.do(`${label} id`, QUICK, () =>
      Promise.resolve(newId("advs"))
    );
    const settled = this.cost;
    const state = await drive(
      spilling(
        (name, kind, work) =>
          step.do(`${label} ${name}`, kind === "turn" ? TURN : QUICK, work),
        bucketStore(bucket),
        `${this.prefix}/steps/${sessionId}`
      ),
      sessionId,
      spec,
      ctx,
      this.model,
      async (totals) => {
        await updateAdvisor(this.db, this.advisorId, {
          costUsd: settled + totals.costUsd,
        });
      }
    );
    const transcriptKey = await step.do(`${label} end`, QUICK, async () => {
      const key = `${this.prefix}/sessions/${sessionId}.json`;
      await bucket.put(
        key,
        JSON.stringify({
          sessionId,
          agent: `advisor ${role}`,
          subjectId: this.advisorId,
          status: state.status,
          outcome: state.outcome ?? "",
          usage: state.usage,
          turns: [],
          messages: [...state.archive, ...state.messages],
        }),
        { httpMetadata: { contentType: "application/json" } }
      );
      return key;
    });
    this.cost = settled + state.usage.costUsd;
    round.sessions.push({
      id: sessionId,
      role,
      turns: state.turns,
      costUsd: state.usage.costUsd,
      transcriptKey,
    });
    return state;
  }

  /** The proposal saved as a version and its column started. */
  private async startColumn(round: AdvisorRound, proposal: Proposal) {
    const { base, step, db, runId, advisorId } = this;
    const { n } = round;
    const parts = { ...this.best.parts, ...proposal.parts };
    const best = this.best.versionId;
    const added = await step.do(`round ${n} column`, QUICK, async () => {
      // A draft in the prompt history, on the best so far, with the exact edits from it.
      const version = await saveRevision(db, {
        agent: base.agent,
        parentId: best ?? base.revision,
        parts,
        kind: "advisor",
        status: "draft",
        title: proposal.name,
        why: proposal.reason,
        author: advisorId,
        edits: proposal.edits,
      });
      const config = roundConfig(
        columnConfigSchema.parse(base.config),
        base.agent,
        version.id,
        `Round ${n}: ${proposal.name}`.slice(0, 80),
        base.filing !== null
      );
      const columnId = await addColumn(db, runId, config);
      return { versionId: version.id, columnId };
    });
    await step.do(`round ${n} start`, QUICK, async () => {
      const params = {
        runId,
        columnId: added.columnId,
        snapshotId: base.filing?.snapshotId ?? base.snapshotId,
        subject: base.subject,
        notify: advisorId,
        ...(base.filing
          ? {
              touched: { story: base.filing.story, entity: base.filing.entity },
            }
          : {}),
      };
      try {
        await this.env.PLAYGROUND_COLUMN.create({ id: added.columnId, params });
      } catch (error) {
        // A retried step finds the column it started.
        await this.env.PLAYGROUND_COLUMN.get(added.columnId).catch(() => {
          throw error;
        });
      }
      return added.columnId;
    });
    round.versionId = added.versionId;
    round.columnId = added.columnId;
    return { ...added, parts };
  }

  /** Waits for a round's column to end, or for the owner's stop. */
  private async waitFor(n: number, columnId: string): Promise<ColumnEnd> {
    const { step, db, advisorId } = this;
    for (let i = 1; i <= MAX_WAITS; i += 1) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- one wait after another
        await step.waitForEvent(`round ${n} wait ${i}`, {
          type: ADVISOR_WAKE,
          timeout: WAIT,
        });
      } catch {
        // A wait that times out is followed by a look, as a wake is.
      }
      // oxlint-disable-next-line no-await-in-loop -- one look after each wait
      const seen = await step.do(`round ${n} look ${i}`, QUICK, async () => {
        const [column] = await db
          .select({ status: playgroundColumn.status })
          .from(playgroundColumn)
          .where(eq(playgroundColumn.id, columnId));
        const [advisor] = await db
          .select({ stop: advisorRun.stopRequested })
          .from(advisorRun)
          .where(eq(advisorRun.id, advisorId));
        return {
          status: column?.status ?? "failed",
          stop: advisor?.stop ?? false,
        };
      });
      if (seen.status === "done" || seen.status === "failed") {
        return seen.status;
      }
      if (seen.stop) {
        return "stopped";
      }
    }
    return "timed out";
  }

  /** Stops a round's column that is still running. */
  private stopColumn(n: number, columnId: string, why: string) {
    return this.step.do(`round ${n} stop column`, QUICK, async () => {
      try {
        const instance = await this.env.PLAYGROUND_COLUMN.get(columnId);
        await instance.terminate();
      } catch {
        // It may have ended in the meantime.
      }
      await failColumns(this.db, [columnId], why);
      return why;
    });
  }

  /** The judge's verdict on a round's column; a better one becomes the best. */
  private async judge(
    round: AdvisorRound,
    ctx: AdvisorContext,
    proposal: Proposal,
    added: {
      versionId: string;
      columnId: string;
      parts: Record<string, string>;
    }
  ) {
    const candidate = await this.step.do(
      `round ${round.n} outputs`,
      QUICK,
      () => this.columnOutputs(added.columnId)
    );
    const judging = await this.session(round, "judge", advisorJudgeSpec, {
      ...ctx,
      candidate: { outputs: candidate, change: changeOf(proposal) },
    });
    const judgement = judging.results.judge as Judgement | undefined;
    if (judging.status !== "done" || !judgement) {
      round.failed = `the judgement failed: ${judging.outcome ?? "no verdict"}`;
      return null;
    }
    Object.assign(round, {
      verdict: judgement.verdict,
      score: judgement.score,
      goalMet: judgement.goalMet,
      reasons: judgement.reasons,
    });
    if (judgement.verdict === "better") {
      this.best = {
        versionId: added.versionId,
        columnId: added.columnId,
        name: proposal.name,
        parts: added.parts,
        judgement,
      };
    }
    return judgement;
  }

  /** One round; why the advisor ends after it, or null to go on. */
  async round(n: number): Promise<string | null> {
    const look = await this.look(n);
    if (look.stop) {
      return `stopped by the owner after ${this.rounds.length} rounds`;
    }
    const ctx = this.contextOf(n, look);
    const round = emptyRound(n);
    this.rounds.push(round);

    const proposing = await this.session(
      round,
      "propose",
      advisorProposeSpec,
      ctx
    );
    const proposal = proposing.results.propose as Proposal | undefined;
    if (proposing.status !== "done" || !proposal) {
      round.failed = proposing.outcome ?? "no proposal";
      return `the proposal of round ${n} failed: ${round.failed}`;
    }
    Object.assign(round, {
      name: proposal.name,
      reason: proposal.reason,
      diagnosis: proposal.diagnosis,
      premiseHolds: proposal.premiseHolds,
      edits: proposal.edits,
    });
    if (proposal.edits.length === 0) {
      round.failed =
        "The goal's premise does not hold, and nothing needs changing.";
      await this.saved(`round ${n} premise`);
      return "the goal's premise does not hold";
    }
    const added = await this.startColumn(round, proposal);
    await this.saved(`round ${n} started`);

    const status = await this.waitFor(n, added.columnId);
    if (status === "stopped" || status === "timed out") {
      await this.stopColumn(n, added.columnId, `the advisor ${status}`);
      round.failed =
        status === "stopped"
          ? "the column was stopped"
          : "the column took too long";
      await this.saved(`round ${n} cut short`);
      return status === "stopped" ? `stopped by the owner in round ${n}` : null;
    }
    if (status === "failed") {
      round.failed = "the column failed";
      await this.saved(`round ${n} failed`);
      return null;
    }

    const judgement = await this.judge(round, ctx, proposal, added);
    await this.saved(`round ${n} record`);
    return judgement?.goalMet && judgement.verdict === "better"
      ? `met the goal in round ${n}`
      : null;
  }

  /** The run's last line: why it ended and its best version. */
  outcome(ended: string | null) {
    return [
      ended ?? `${this.rounds.length} rounds`,
      this.best.versionId
        ? `best: "${this.best.name}" (${this.best.judgement?.score ?? "?"}/10)`
        : "no round beat the column it started from",
    ].join("; ");
  }
}

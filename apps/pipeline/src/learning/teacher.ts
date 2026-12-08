import {
  AGENT_NAMES,
  renderOutputs,
  renderTranscript,
} from "@world-ledger/agents/advisor/view";
import type { Model } from "@world-ledger/agents/harness/model";
import type { AgentSpec } from "@world-ledger/agents/harness/session";
import {
  replayJudgeSpec,
  teacherSpec,
} from "@world-ledger/agents/teacher/spec";
import type {
  ReplayJudgeContext,
  ReplayVerdict,
  Taught,
  TeacherContext,
} from "@world-ledger/agents/teacher/spec";
import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import type { CodeProposal } from "@world-ledger/db/schema/cases";
import { agentSession } from "@world-ledger/db/schema/ledger";
import {
  playgroundColumn,
  playgroundRun,
} from "@world-ledger/db/schema/playground";
import { newId } from "@world-ledger/domain/ids";
import { caseScopeNames, faultNames } from "@world-ledger/domain/vocabulary";
import { tunedFlags } from "@world-ledger/store/learning/regulate";
import {
  caseById,
  liveLessons,
  markSeen,
  setEvidence,
  teacherRunById,
  unreadCases,
  updateTeacherRun,
  withCode,
} from "@world-ledger/store/learning/teacher";
import type {
  LessonEvidence,
  ReplayEvidence,
  TeachableCase,
} from "@world-ledger/store/learning/teacher";
import { playgroundAgents } from "@world-ledger/store/playground/config";
import type { PlaygroundAgent } from "@world-ledger/store/playground/config";
import {
  liveRevision,
  saveRevision,
} from "@world-ledger/store/prompts/history";
import { readRecord } from "@world-ledger/store/records";
import { searchLedger } from "@world-ledger/store/search";
import { WorkflowEntrypoint } from "cloudflare:workers";
import type {
  WorkflowEvent,
  WorkflowStep,
  WorkflowStepConfig,
} from "cloudflare:workers";
import { asc, eq, inArray } from "drizzle-orm";

import { drive } from "../drive";
import { startReplay } from "../playground/replay";
import type { ReplayRun } from "../playground/replay";
import { loadChoices, readerModel } from "../reader/context";
import { bucketStore, spilling } from "../reader/spill";
import type { TeacherRunParams } from "../rpc";
import { stoppedBy } from "../stopped";

// The teacher's run (learning.md §6.2, §7): for each agent with cases no teacher has read, a
// tier-1 session proposes lessons as exact edits to the live prompt; each becomes a proposed
// revision and is replayed beside the live one on its cases and a control set; once the replays
// end, a tier-1 judge reads each pair of runs, and the verdicts are left on the revision for the
// owner's decision. Nothing here makes a revision live.

const TURN: WorkflowStepConfig = {
  retries: { limit: 3, delay: "30 seconds", backoff: "exponential" },
  timeout: "15 minutes",
};
const QUICK: WorkflowStepConfig = {
  retries: { limit: 5, delay: "5 seconds", backoff: "exponential" },
  timeout: "2 minutes",
};
// The replays are waited for in looks this far apart, this many at most: about an hour.
const WAIT = "2 minutes";
const LOOKS = 30;
// Controls per lesson: recent work nobody corrected.
const CONTROLS = 2;
const MAX_JSON = 4000;
const PREFIX = "learning";

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max)}…` : text;

const json = (value: unknown) =>
  value === null || value === undefined
    ? "none"
    : clip(JSON.stringify(value), MAX_JSON);

const dateOf = (at: Date) => at.toISOString().slice(0, 10);

/** One case in a line or two, as the teacher's opening lists them. */
const caseLine = (c: TeachableCase) =>
  `- ${c.id} (${dateOf(c.createdAt)}, ${c.action}, ${faultNames[c.fault]}, ${caseScopeNames[c.scope].toLowerCase()})${c.subjectLabel ? ` about ${c.subjectLabel}` : ""}: "${c.reason.replaceAll("\n", " ")}"${c.model ? ` [made by ${c.model}${c.promptRevision ? `, prompt ${c.promptRevision}` : ""}]` : ""}`;

/** One case whole, for the teacher's read_case and the judge's opening. */
const caseText = (c: TeachableCase) =>
  `${caseLine(c)}
What the owner did: ${c.action} on ${c.subjectKind} ${c.subjectId}
Before: ${json(c.before)}
After: ${json(c.after)}
Outcome: ${json(c.outcome)}
Session: ${c.sessionId ?? "none recorded"}`;

const readJson = async (bucket: R2Bucket, key: string | null) => {
  if (!key) {
    return null;
  }
  const object = await bucket.get(key);
  return object ? ((await object.json()) as unknown) : null;
};

interface Group {
  agent: PlaygroundAgent;
  caseIds: string[];
}

interface Proposed {
  agent: PlaygroundAgent;
  revisionId: string;
  n: number;
  title: string;
  // The edits, as the judge reads them.
  change: string;
  grown: string[];
  runs: ReplayRun[];
}

const changeOf = (edits: Taught["lessons"][number]["edits"]) =>
  edits
    .map(
      (e, i) =>
        `${i + 1}. In ${e.part}, "${clip(e.find, 300)}" becomes "${clip(e.replace, 600)}"`
    )
    .join("\n");

/** Waits until every replay's columns have ended, or the waiting is up. */
const waitFor = async (step: WorkflowStep, db: Database, runIds: string[]) => {
  for (let look = 1; look <= LOOKS; look += 1) {
    // oxlint-disable-next-line no-await-in-loop -- a look between waits
    await step.sleep(`wait ${look}`, WAIT);
    // oxlint-disable-next-line no-await-in-loop -- a look between waits
    const open = await step.do(`look ${look}`, QUICK, async () => {
      const columns = await db
        .select({ status: playgroundColumn.status })
        .from(playgroundColumn)
        .where(inArray(playgroundColumn.runId, runIds));
      const runs = await db
        .select({ status: playgroundRun.status })
        .from(playgroundRun)
        .where(inArray(playgroundRun.id, runIds));
      return [...columns, ...runs].filter(
        (r) => r.status === "waiting" || r.status === "running"
      ).length;
    });
    if (open === 0) {
      return;
    }
  }
};

export class TeacherRun extends WorkflowEntrypoint<Env, TeacherRunParams> {
  private cost = 0;

  async run(
    event: Readonly<WorkflowEvent<TeacherRunParams>>,
    step: WorkflowStep
  ): Promise<string> {
    const { runId } = event.payload;
    const db = createDb(this.env);
    const model = readerModel(this.env, await loadChoices(db));
    try {
      const groups = await step.do("cases", QUICK, async () => {
        const run = await teacherRunById(db, runId);
        const out: Group[] = [];
        for (const agent of playgroundAgents) {
          // oxlint-disable-next-line no-await-in-loop -- three small reads
          const cases = await unreadCases(db, agent, run?.trial ?? false);
          if (cases.length > 0) {
            out.push({ agent, caseIds: cases.map((c) => c.id) });
          }
        }
        await updateTeacherRun(db, runId, {
          cases: out.flatMap((g) => g.caseIds),
        });
        return out;
      });
      const proposed: Proposed[] = [];
      let code: CodeProposal[] = [];
      const summaries: string[] = [];
      for (const group of groups) {
        // oxlint-disable-next-line no-await-in-loop -- one agent at a time
        const taught = await this.teach(step, db, model, runId, group);
        if (!taught) {
          continue;
        }
        summaries.push(`${AGENT_NAMES[group.agent]}: ${taught.summary}`);
        code = withCode(code, group.agent, taught.code);
        // oxlint-disable-next-line no-await-in-loop -- each lesson saved, then replayed
        proposed.push(...(await this.propose(step, db, runId, group, taught)));
      }
      await step.do("proposed", QUICK, async () => {
        await updateTeacherRun(db, runId, {
          status: proposed.length > 0 ? "replaying" : "done",
          lessons: proposed.map((p) => p.revisionId),
          replays: proposed.flatMap((p) => p.runs.map((r) => r.runId)),
          codeProposals: code,
          summary: summaries.join("\n") || "No new cases to learn from.",
          costUsd: this.cost,
          ...(proposed.length > 0 ? {} : { endedAt: new Date() }),
        });
        return proposed.length;
      });
      if (proposed.length === 0) {
        return "nothing to replay";
      }
      await waitFor(
        step,
        db,
        proposed.flatMap((p) => p.runs.map((r) => r.runId))
      );
      for (const lesson of proposed) {
        // oxlint-disable-next-line no-await-in-loop -- one lesson's verdicts at a time
        await this.judge(step, db, model, runId, lesson);
      }
      await step.do("done", QUICK, async () => {
        await updateTeacherRun(db, runId, {
          status: "done",
          costUsd: this.cost,
          endedAt: new Date(),
        });
        return "done";
      });
      return `${proposed.length} lessons replayed`;
    } catch (error) {
      await step.do("failed", QUICK, async () => {
        await updateTeacherRun(db, runId, {
          status: "failed",
          error: stoppedBy(error),
          costUsd: this.cost,
          endedAt: new Date(),
        });
        return "failed";
      });
      throw error;
    }
  }

  /** A tier-1 session, its transcript kept beside the run's. */
  private async session<Ctx>(
    step: WorkflowStep,
    db: Database,
    model: Model,
    runId: string,
    label: string,
    spec: AgentSpec<Ctx>,
    ctx: Ctx
  ) {
    const sessionId = await step.do(`${label} id`, QUICK, () =>
      Promise.resolve(newId("tchs"))
    );
    const settled = this.cost;
    const state = await drive(
      spilling(
        (name, kind, work) =>
          step.do(`${label} ${name}`, kind === "turn" ? TURN : QUICK, work),
        bucketStore(this.env.DOCUMENTS),
        `${PREFIX}/${runId}/steps/${sessionId}`
      ),
      sessionId,
      spec,
      ctx,
      model,
      async (totals) => {
        await updateTeacherRun(db, runId, {
          costUsd: settled + totals.costUsd,
        });
      }
    );
    this.cost = settled + state.usage.costUsd;
    await step.do(`${label} end`, QUICK, async () => {
      await this.env.DOCUMENTS.put(
        `${PREFIX}/${runId}/sessions/${sessionId}.json`,
        JSON.stringify({
          sessionId,
          agent: label,
          subjectId: runId,
          status: state.status,
          outcome: state.outcome ?? "",
          usage: state.usage,
          turns: [],
          messages: [...state.archive, ...state.messages],
        }),
        { httpMetadata: { contentType: "application/json" } }
      );
      return sessionId;
    });
    return state;
  }

  /** One agent's cases read and its lessons proposed; null when the session did not finish. */
  private async teach(
    step: WorkflowStep,
    db: Database,
    model: Model,
    runId: string,
    group: Group
  ): Promise<(Taught & { live: { id: string; n: number } }) | null> {
    const { agent } = group;
    const opened = await step.do(`${agent} open`, QUICK, async () => {
      const live = await liveRevision(db, agent);
      const [lessons, flags] = await Promise.all([
        liveLessons(db, agent),
        tunedFlags(db),
      ]);
      const found = await Promise.all(
        group.caseIds.map((id) => caseById(db, id))
      );
      const cases = found.filter((c): c is TeachableCase => c !== null);
      return {
        live,
        lines: cases.map(caseLine).join("\n"),
        everywhere: cases
          .filter((c) => c.scope === "everywhere")
          .map((c) => c.id),
        lessons: lessons
          .map(
            (l) =>
              `- r${l.n}: ${l.title} (${l.status}${l.liveAt ? `, live from ${dateOf(new Date(l.liveAt))}` : ""})`
          )
          .join("\n"),
        flags: flags
          .map(
            (f) =>
              `- ${f.kind}: ${f.confirmed} confirmed, ${f.dismissed} dismissed`
          )
          .join("\n"),
      };
    });
    if (!opened.live) {
      return null;
    }
    const { live } = opened;
    const known = new Set(group.caseIds);
    const ctx: TeacherContext = {
      agentName: AGENT_NAMES[agent],
      revision: `${AGENT_NAMES[agent]}'s r${live.n}, from the code's ${live.shipped}`,
      parts: live.parts,
      cases: opened.lines,
      lessons: opened.lessons,
      flags: opened.flags,
      caseIds: known,
      everywhere: new Set(opened.everywhere),
      readCase: async (id) => {
        const c = known.has(id) ? await caseById(db, id) : null;
        return c ? caseText(c) : `${id} is not one of your cases.`;
      },
      readTranscript: async (id, from, to) => {
        const c = known.has(id) ? await caseById(db, id) : null;
        if (!c?.sessionId) {
          return "No session is recorded for this case.";
        }
        const [session] = await db
          .select({ key: agentSession.transcriptKey })
          .from(agentSession)
          .where(eq(agentSession.id, c.sessionId));
        return renderTranscript(
          await readJson(this.env.DOCUMENTS, session?.key ?? null),
          from,
          to
        );
      },
      searchLedger: async (query) => {
        const found = await searchLedger(db, query);
        return found.text;
      },
      readRecord: async (id) => {
        const record = await readRecord(db, id);
        return record.text;
      },
    };
    const state = await this.session(
      step,
      db,
      model,
      runId,
      `${agent} teach`,
      teacherSpec,
      ctx
    );
    const taught = state.results.teach as Taught | undefined;
    if (state.status !== "done" || !taught) {
      return null;
    }
    // Read, so the next run starts from what is new; a session that failed leaves them unread.
    await step.do(`${agent} seen`, QUICK, async () => {
      await markSeen(db, group.caseIds, runId);
      return group.caseIds.length;
    });
    return { ...taught, live: { id: live.id, n: live.n } };
  }

  /** Each lesson saved as a proposed revision on the live one, and its replay started. */
  private async propose(
    step: WorkflowStep,
    db: Database,
    runId: string,
    group: Group,
    taught: Taught & { live: { id: string; n: number } }
  ): Promise<Proposed[]> {
    const out: Proposed[] = [];
    for (const [i, lesson] of taught.lessons.entries()) {
      const label = `${group.agent} lesson ${i + 1}`;
      // oxlint-disable-next-line no-await-in-loop -- saved, then replayed
      const saved = await step.do(`${label} save`, QUICK, async () => {
        const grew =
          lesson.grown.length > 0
            ? `\n\nIt grows ${lesson.grown.join(", ")} by more than a tenth.`
            : "";
        const revision = await saveRevision(db, {
          agent: group.agent,
          parentId: taught.live.id,
          parts: lesson.parts,
          kind: "lesson",
          status: "proposed",
          title: lesson.title,
          why: `${lesson.why}${grew}`,
          author: runId,
          edits: lesson.edits,
          cases: lesson.cases,
        });
        return { id: revision.id, n: revision.n };
      });
      // oxlint-disable-next-line no-await-in-loop -- saved, then replayed
      const replay = await step.do(`${label} replay`, QUICK, async () => {
        const started = await startReplay(this.env, {
          agent: group.agent,
          revision: saved.id,
          caseIds: lesson.cases,
          controls: CONTROLS,
          startedBy: runId,
        });
        return "refused" in started ? { runs: [], skipped: [] } : started;
      });
      out.push({
        agent: group.agent,
        revisionId: saved.id,
        n: saved.n,
        title: lesson.title,
        change: changeOf(lesson.edits),
        grown: lesson.grown,
        runs: replay.runs,
      });
    }
    return out;
  }

  /** Each of a lesson's replay runs judged, and the verdicts left on its revision. */
  private async judge(
    step: WorkflowStep,
    db: Database,
    model: Model,
    runId: string,
    lesson: Proposed
  ) {
    const verdicts: ReplayEvidence[] = [];
    for (const run of lesson.runs) {
      const label = `judge ${lesson.revisionId} ${run.runId}`;
      // oxlint-disable-next-line no-await-in-loop -- one pair of runs at a time
      const pair = await step.do(`${label} read`, QUICK, async () => {
        const columns = await db
          .select({
            status: playgroundColumn.status,
            outputsKey: playgroundColumn.outputsKey,
          })
          .from(playgroundColumn)
          .where(eq(playgroundColumn.runId, run.runId))
          .orderBy(asc(playgroundColumn.position));
        const [live, candidate] = columns;
        const done = live?.status === "done" && candidate?.status === "done";
        const c = run.caseId ? await caseById(db, run.caseId) : null;
        return {
          done,
          case: c ? caseText(c) : null,
          live: done
            ? renderOutputs(
                await readJson(this.env.DOCUMENTS, live.outputsKey),
                lesson.agent
              )
            : "",
          candidate: done
            ? renderOutputs(
                await readJson(this.env.DOCUMENTS, candidate.outputsKey),
                lesson.agent
              )
            : "",
        };
      });
      if (!pair.done) {
        verdicts.push({
          runId: run.runId,
          caseId: run.caseId,
          faultInLive: null,
          faultInCandidate: null,
          worse: false,
          reasons: "A column did not finish, so the pair was not judged.",
          costUsd: 0,
        });
        continue;
      }
      const ctx: ReplayJudgeContext = {
        agentName: AGENT_NAMES[lesson.agent],
        case: pair.case,
        change: lesson.change,
        live: pair.live,
        candidate: pair.candidate,
      };
      const before = this.cost;
      // oxlint-disable-next-line no-await-in-loop -- one pair of runs at a time
      const state = await this.session(
        step,
        db,
        model,
        runId,
        label,
        replayJudgeSpec,
        ctx
      );
      const verdict = state.results.judge as ReplayVerdict | undefined;
      verdicts.push({
        runId: run.runId,
        caseId: run.caseId,
        faultInLive: verdict?.faultInLive ?? null,
        faultInCandidate: verdict?.faultInCandidate ?? null,
        worse: verdict?.worse ?? false,
        reasons:
          verdict?.reasons ??
          `The judge did not finish: ${state.outcome ?? ""}`,
        costUsd: this.cost - before,
      });
    }
    const cases = verdicts.filter((v) => v.caseId !== null);
    const controls = verdicts.filter((v) => v.caseId === null);
    const evidence: LessonEvidence = {
      teacherRunId: runId,
      runs: verdicts,
      fixed: cases.filter(
        (v) => v.faultInLive === true && v.faultInCandidate === false
      ).length,
      judged: cases.filter((v) => v.faultInCandidate !== null).length,
      controlsWorse: controls.filter((v) => v.worse).length,
      controls: controls.length,
      grown: lesson.grown,
    };
    await step.do(`evidence ${lesson.revisionId}`, QUICK, async () => {
      await setEvidence(db, lesson.revisionId, evidence);
      await updateTeacherRun(db, runId, { costUsd: this.cost });
      return evidence.fixed;
    });
  }
}

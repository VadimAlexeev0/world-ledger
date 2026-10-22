import type { Database } from "@world-ledger/db";
import { caseUse, ownerCase, teacherRun } from "@world-ledger/db/schema/cases";
import { agentSession, agentTurn } from "@world-ledger/db/schema/ledger";
import { promptRevision } from "@world-ledger/db/schema/prompts";
import { caseScopes, faultKinds } from "@world-ledger/ledger/vocabulary";
import { NOT_PRECEDENTS } from "@world-ledger/store/cases/precedents";
import {
  RECURRENCES,
  flagPrecision,
} from "@world-ledger/store/learning/regulate";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import { transcriptSchema } from "./playground";

// The Learning tab (DESIGN.md §15.2, LEARNING-PLAN.md §8–9): what the owner's cases taught. The
// fault rate is cases per 100 finished agent sessions, week by week; a recurrence is a later case
// of a live lesson's agent and kind; flag precision is confirmed against dismissed. Every read is
// bounded: twelve weeks of cases, a page of the table, the last runs.

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const WEEKS = 12;
const RUNS = 20;
const LESSONS = 100;
// The fault rate before a lesson went live is measured over this many weeks.
const BEFORE_WEEKS = 4;

export const LEARNING_AGENTS = [
  "reader",
  "story_editor",
  "entity_editor",
] as const;
type LearningAgent = (typeof LEARNING_AGENTS)[number];

const learnable = (): SQL | undefined =>
  and(
    eq(ownerCase.status, "done"),
    notInArray(ownerCase.action, [...NOT_PRECEDENTS])
  );

const time = (d: Date | null) => d?.getTime() ?? null;

const agentSchema = z.enum(LEARNING_AGENTS);

export const learningSchema = z.object({
  now: z.number(),
  weekStarts: z.array(z.number()),
  tiles: z.object({
    casesWeek: z.number(),
    rate: z.number().nullable(),
    rateWeeks: z.array(z.number().nullable()),
    lessonsLive: z.number(),
    waiting: z.number(),
    recurrences: z.number(),
    flagPrecision: z.number().nullable(),
    flagDecisions: z.number(),
  }),
  // Cases by kind of fault, week by week.
  byFault: z.array(
    z.object({ fault: z.enum(faultKinds), weeks: z.array(z.number()) })
  ),
  // Cases per 100 finished sessions, by agent and week; null where no session ran.
  byAgent: z.array(
    z.object({
      agent: agentSchema,
      weeks: z.array(z.number().nullable()),
      // When a lesson of this agent went live, for a mark on its line.
      lessonsAt: z.array(z.number()),
    })
  ),
  lessons: z.array(
    z.object({
      id: z.string(),
      agent: z.string(),
      n: z.number(),
      title: z.string(),
      status: z.string(),
      liveAt: z.number().nullable(),
      cases: z.number(),
      before: z.number().nullable(),
      since: z.number().nullable(),
      recurrences: z.number(),
      backWithTeacher: z.boolean(),
    })
  ),
  flags: z.array(
    z.object({
      kind: z.string(),
      confirmed: z.number(),
      dismissed: z.number(),
      tuned: z.boolean(),
    })
  ),
  runs: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      trial: z.boolean(),
      startedBy: z.string(),
      reason: z.string().nullable(),
      cases: z.number(),
      lessons: z.array(z.string()),
      replays: z.number(),
      codeProposals: z.array(
        z.object({
          agent: z.string(),
          title: z.string(),
          detail: z.string(),
          cases: z.array(z.string()),
        })
      ),
      summary: z.string().nullable(),
      costUsd: z.number(),
      error: z.string().nullable(),
      startedAt: z.number(),
      endedAt: z.number().nullable(),
    })
  ),
});
export type Learning = z.infer<typeof learningSchema>;

interface CaseLite {
  id: string;
  at: number;
  agent: string | null;
  fault: (typeof faultKinds)[number];
  action: string;
  before: unknown;
}

const weekOf = (at: number, start: number) =>
  Math.floor((at - start) / WEEK_MS);

/** Outputs (finished sessions) per agent and week, from twelve weeks ago. */
const outputsByWeek = async (db: Database, start: number) => {
  const rows = await db
    .select({
      agent: agentSession.agent,
      week: sql<number>`cast((${agentSession.startedAt} - ${start}) / ${WEEK_MS} as integer)`,
      n: count(),
    })
    .from(agentSession)
    .where(
      and(
        gte(agentSession.startedAt, new Date(start)),
        eq(agentSession.status, "done"),
        inArray(agentSession.agent, [...LEARNING_AGENTS])
      )
    )
    .groupBy(agentSession.agent, sql`2`);
  const out = new Map<string, number[]>();
  for (const agent of LEARNING_AGENTS) {
    out.set(
      agent,
      Array.from({ length: WEEKS }, () => 0)
    );
  }
  for (const r of rows) {
    const weeks = out.get(r.agent);
    if (weeks && r.week >= 0 && r.week < WEEKS) {
      weeks[r.week] = r.n;
    }
  }
  return out;
};

const rate = (cases: number, outputs: number) =>
  outputs > 0 ? Math.round((cases / outputs) * 1000) / 10 : null;

/** Outputs of an agent between two moments, for a lesson's before and since. */
const outputsBetween = async (
  db: Database,
  agent: string,
  from: number,
  to: number
) => {
  const [row] = await db
    .select({ n: count() })
    .from(agentSession)
    .where(
      and(
        eq(agentSession.agent, agent as LearningAgent),
        eq(agentSession.status, "done"),
        gte(agentSession.startedAt, new Date(from)),
        sql`${agentSession.startedAt} < ${to}`
      )
    );
  return row?.n ?? 0;
};

const lessonEffects = async (
  db: Database,
  cases: CaseLite[],
  now: number
): Promise<Learning["lessons"]> => {
  const lessons = await db
    .select({
      id: promptRevision.id,
      agent: promptRevision.agent,
      n: promptRevision.n,
      title: promptRevision.title,
      status: promptRevision.status,
      liveAt: promptRevision.liveAt,
      cases: promptRevision.cases,
    })
    .from(promptRevision)
    .where(
      and(eq(promptRevision.kind, "lesson"), isNotNull(promptRevision.liveAt))
    )
    .orderBy(desc(promptRevision.liveAt))
    .limit(LESSONS);
  const allIds = [...new Set(lessons.flatMap((l) => l.cases))];
  const own =
    allIds.length === 0
      ? []
      : await db
          .select({ id: ownerCase.id, fault: ownerCase.fault })
          .from(ownerCase)
          .where(inArray(ownerCase.id, allIds.slice(0, 90)));
  const faultOf = new Map(own.map((c) => [c.id, c.fault]));
  const out: Learning["lessons"] = [];
  for (const l of lessons) {
    const liveAt = l.liveAt?.getTime() ?? now;
    const agent =
      {
        reader: "reader",
        storyEditor: "story_editor",
        entityEditor: "entity_editor",
      }[l.agent] ?? l.agent;
    const faults = new Set(
      l.cases.flatMap((id) => {
        const f = faultOf.get(id);
        return f ? [f] : [];
      })
    );
    const same = cases.filter((c) => c.agent === agent && faults.has(c.fault));
    const before = same.filter(
      (c) => c.at < liveAt && c.at >= liveAt - BEFORE_WEEKS * WEEK_MS
    ).length;
    const since = same.filter((c) => c.at >= liveAt).length;
    // oxlint-disable-next-line no-await-in-loop -- a few lessons, two counts each
    const [outBefore, outSince] = await Promise.all([
      outputsBetween(db, agent, liveAt - BEFORE_WEEKS * WEEK_MS, liveAt),
      outputsBetween(db, agent, liveAt, now),
    ]);
    out.push({
      id: l.id,
      agent: l.agent,
      n: l.n,
      title: l.title,
      status: l.status,
      liveAt: time(l.liveAt),
      cases: l.cases.length,
      before: rate(before, outBefore),
      since: rate(since, outSince),
      recurrences: since,
      backWithTeacher: since >= RECURRENCES,
    });
  }
  return out;
};

/** The tab's figures, charts, live lessons, flags and teacher runs. */
export const loadLearning = async (
  db: Database,
  now: number = Date.now()
): Promise<Learning> => {
  const start = now - WEEKS * WEEK_MS;
  const [rows, outputs, waitingRows, runs] = await Promise.all([
    db
      .select({
        id: ownerCase.id,
        at: ownerCase.createdAt,
        agent: ownerCase.agent,
        fault: ownerCase.fault,
        action: ownerCase.action,
        before: ownerCase.before,
      })
      .from(ownerCase)
      .where(and(learnable(), gte(ownerCase.createdAt, new Date(start))))
      .orderBy(desc(ownerCase.createdAt))
      .limit(5000),
    outputsByWeek(db, start),
    db
      .select({ n: count() })
      .from(promptRevision)
      .where(eq(promptRevision.status, "proposed")),
    db
      .select()
      .from(teacherRun)
      .orderBy(desc(teacherRun.startedAt))
      .limit(RUNS),
  ]);
  const cases: CaseLite[] = rows.map((r) => ({ ...r, at: r.at.getTime() }));
  const weekStarts = Array.from(
    { length: WEEKS },
    (_, i) => start + i * WEEK_MS
  );
  const byFault = faultKinds
    .map((fault) => {
      const weeks = Array.from({ length: WEEKS }, () => 0);
      for (const c of cases) {
        const w = weekOf(c.at, start);
        if (c.fault === fault && w >= 0 && w < WEEKS) {
          weeks[w] = (weeks[w] ?? 0) + 1;
        }
      }
      return { fault, weeks };
    })
    .filter((f) => f.weeks.some((n) => n > 0));
  const lessons = await lessonEffects(db, cases, now);
  const byAgent = LEARNING_AGENTS.map((agent) => {
    const out = outputs.get(agent) ?? [];
    const weeks = out.map((n, i) =>
      rate(
        cases.filter((c) => c.agent === agent && weekOf(c.at, start) === i)
          .length,
        n
      )
    );
    const key = {
      reader: "reader",
      story_editor: "storyEditor",
      entity_editor: "entityEditor",
    }[agent];
    return {
      agent,
      weeks,
      lessonsAt: lessons.flatMap((l) =>
        l.agent === key && l.liveAt ? [l.liveAt] : []
      ),
    };
  });
  const allOutputs = (i: number) =>
    LEARNING_AGENTS.reduce((s, a) => s + (outputs.get(a)?.[i] ?? 0), 0);
  const agentCases = (i: number) =>
    cases.filter(
      (c) =>
        LEARNING_AGENTS.some((a) => a === c.agent) && weekOf(c.at, start) === i
    ).length;
  const rateWeeks = weekStarts.map((_, i) =>
    rate(agentCases(i), allOutputs(i))
  );
  const flags = flagPrecision(cases);
  const confirmed = flags.reduce((s, f) => s + f.confirmed, 0);
  const decisions = flags.reduce((s, f) => s + f.confirmed + f.dismissed, 0);
  return learningSchema.parse({
    now,
    weekStarts,
    tiles: {
      casesWeek: cases.filter((c) => c.at >= now - WEEK_MS).length,
      rate: rateWeeks.at(-1) ?? null,
      rateWeeks,
      lessonsLive: lessons.filter((l) => l.status === "live").length,
      waiting: waitingRows[0]?.n ?? 0,
      recurrences: lessons
        .filter((l) => l.status === "live")
        .reduce((s, l) => s + l.recurrences, 0),
      flagPrecision: decisions > 0 ? confirmed / decisions : null,
      flagDecisions: decisions,
    },
    byFault,
    byAgent,
    lessons,
    flags,
    runs: runs.map((r) => ({
      id: r.id,
      status: r.status,
      trial: r.trial,
      startedBy: r.startedBy,
      reason: r.reason,
      cases: r.cases.length,
      lessons: r.lessons,
      replays: r.replays.length,
      codeProposals: r.codeProposals,
      summary: r.summary,
      costUsd: r.costUsd,
      error: r.error,
      startedAt: r.startedAt.getTime(),
      endedAt: time(r.endedAt),
    })),
  });
};

// The case table: newest first, a page at a time, by agent and kind of fault; trial cases too,
// marked, so a development session's trial shows beside the owner's work.

export const casesFilterSchema = z.object({
  page: z.number().int().min(0).default(0),
  size: z.number().int().min(1).max(100).default(50),
  agent: agentSchema.optional(),
  fault: z.enum(faultKinds).optional(),
});

const caseRowSchema = z.object({
  id: z.string(),
  at: z.number(),
  action: z.string(),
  status: z.string(),
  subjectKind: z.string(),
  subjectId: z.string(),
  subjectLabel: z.string().nullable(),
  agent: z.string().nullable(),
  fault: z.enum(faultKinds),
  scope: z.enum(caseScopes),
  reason: z.string(),
  uses: z.number(),
  lessonRevision: z.string().nullable(),
  storyId: z.string().nullable(),
});

export const casePageSchema = z.object({
  rows: z.array(caseRowSchema),
  total: z.number(),
});

export const loadCases = async (
  db: Database,
  filter: z.infer<typeof casesFilterSchema>
) => {
  const where = and(
    or(eq(ownerCase.status, "done"), eq(ownerCase.status, "trial")),
    notInArray(ownerCase.action, [...NOT_PRECEDENTS]),
    filter.agent ? eq(ownerCase.agent, filter.agent) : undefined,
    filter.fault ? eq(ownerCase.fault, filter.fault) : undefined
  );
  const [rows, [total]] = await Promise.all([
    db
      .select()
      .from(ownerCase)
      .where(where)
      .orderBy(desc(ownerCase.createdAt))
      .limit(filter.size)
      .offset(filter.page * filter.size),
    db.select({ n: count() }).from(ownerCase).where(where),
  ]);
  const ids = rows.map((r) => r.id);
  const uses =
    ids.length === 0
      ? []
      : await db
          .select({ caseId: caseUse.caseId, n: count() })
          .from(caseUse)
          .where(inArray(caseUse.caseId, ids))
          .groupBy(caseUse.caseId);
  const usesOf = new Map(uses.map((u) => [u.caseId, u.n]));
  return casePageSchema.parse({
    rows: rows.map((r) => ({
      id: r.id,
      at: r.createdAt.getTime(),
      action: r.action,
      status: r.status,
      subjectKind: r.subjectKind,
      subjectId: r.subjectId,
      subjectLabel: r.subjectLabel,
      agent: r.agent,
      fault: r.fault,
      scope: r.scope,
      reason: r.reason,
      uses: usesOf.get(r.id) ?? 0,
      lessonRevision: r.lessonRevision,
      storyId: r.storyId,
    })),
    total: total?.n ?? 0,
  });
};

// A case opened: its reasoning, the record before and after, the session behind it, and each
// session it was shown to as a precedent, with whether the same fault came back there.

const MAX_USES = 20;

export const caseDetailSchema = z.object({
  id: z.string(),
  reason: z.string(),
  before: z.unknown(),
  after: z.unknown(),
  outcome: z.unknown(),
  author: z.string(),
  model: z.string().nullable(),
  promptRevision: z.string().nullable(),
  session: z
    .object({
      id: z.string(),
      agent: z.string(),
      status: z.string(),
      hasTranscript: z.boolean(),
    })
    .nullable(),
  uses: z.array(
    z.object({
      sessionId: z.string(),
      agent: z.string(),
      subjectId: z.string(),
      at: z.number(),
      recurred: z.boolean(),
    })
  ),
});

export const loadCaseDetail = async (db: Database, id: string) => {
  const [row] = await db.select().from(ownerCase).where(eq(ownerCase.id, id));
  if (!row) {
    return null;
  }
  const [[session], uses] = await Promise.all([
    row.sessionId
      ? db
          .select({
            id: agentSession.id,
            agent: agentSession.agent,
            status: agentSession.status,
            transcriptKey: agentSession.transcriptKey,
          })
          .from(agentSession)
          .where(eq(agentSession.id, row.sessionId))
      : Promise.resolve([]),
    db
      .select()
      .from(caseUse)
      .where(eq(caseUse.caseId, id))
      .orderBy(desc(caseUse.createdAt))
      .limit(MAX_USES),
  ]);
  const recurred = await Promise.all(
    uses.map(async (u) => {
      const [later] = await db
        .select({ id: ownerCase.id })
        .from(ownerCase)
        .where(
          and(
            gt(ownerCase.createdAt, u.createdAt),
            eq(ownerCase.agent, u.agent),
            eq(ownerCase.fault, row.fault),
            or(
              eq(ownerCase.storyId, u.subjectId),
              eq(ownerCase.subjectId, u.subjectId)
            )
          )
        )
        .limit(1);
      return later !== undefined;
    })
  );
  return caseDetailSchema.parse({
    id: row.id,
    reason: row.reason,
    before: row.before,
    after: row.after,
    outcome: row.outcome,
    author: row.author,
    model: row.model,
    promptRevision: row.promptRevision,
    session: session
      ? {
          id: session.id,
          agent: session.agent,
          status: session.status,
          hasTranscript: Boolean(session.transcriptKey),
        }
      : null,
    uses: uses.map((u, i) => ({
      sessionId: u.sessionId,
      agent: u.agent,
      subjectId: u.subjectId,
      at: u.createdAt.getTime(),
      recurred: recurred[i] ?? false,
    })),
  });
};

/** A production session's transcript, in the playground's shape, so the console draws it alike. */
export const loadSessionTranscript = async (
  db: Database,
  readObject: (key: string) => Promise<string | null>,
  sessionId: string
) => {
  const [session] = await db
    .select({
      agent: agentSession.agent,
      subjectId: agentSession.subjectId,
      status: agentSession.status,
      outcome: agentSession.outcome,
      transcriptKey: agentSession.transcriptKey,
    })
    .from(agentSession)
    .where(eq(agentSession.id, sessionId));
  if (!session?.transcriptKey?.startsWith("sessions/")) {
    return null;
  }
  const [text, turns] = await Promise.all([
    readObject(session.transcriptKey),
    db
      .select()
      .from(agentTurn)
      .where(eq(agentTurn.sessionId, sessionId))
      .orderBy(asc(agentTurn.n)),
  ]);
  if (text === null) {
    return null;
  }
  const raw = z
    .object({ messages: z.array(z.unknown()).default([]) })
    .parse(JSON.parse(text));
  return transcriptSchema.parse({
    sessionId,
    agent: session.agent,
    subjectId: session.subjectId,
    status: session.status,
    outcome: session.outcome ?? "",
    turns: turns.map((t) => ({
      n: t.n,
      phase: t.phase,
      model: t.model,
      provider: t.provider,
      effort: t.effort,
      inputTokens: t.inputTokens,
      cachedTokens: t.cachedTokens,
      outputTokens: t.outputTokens,
      reasoningTokens: t.reasoningTokens,
      costUsd: t.costUsd,
      latencyMs: t.latencyMs,
      outcome: t.outcome,
      errors: t.errors,
    })),
    messages: raw.messages,
  });
};

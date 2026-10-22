import type { Database } from "@world-ledger/db";
import { ownerCase } from "@world-ledger/db/schema/cases";
import { advisorRun } from "@world-ledger/db/schema/playground";
import {
  promptLive,
  promptRevision,
  revisionKinds,
  revisionStatuses,
} from "@world-ledger/db/schema/prompts";
import { playgroundAgents } from "@world-ledger/store/playground/config";
import type { PlaygroundAgent } from "@world-ledger/store/playground/config";
import { desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";

// The prompt history (DESIGN.md §14.4, LEARNING-PLAN.md §6.1): each agent's revisions, newest
// first, without their text; one revision whole beside its parent, for the difference.

const HISTORY = 100;

export const agentSchema = z.enum(
  playgroundAgents as [PlaygroundAgent, ...PlaygroundAgent[]]
);

const judgedSchema = z
  .object({
    verdict: z.enum(["better", "same", "worse"]).nullable(),
    score: z.number().nullable(),
    best: z.boolean(),
  })
  .nullable();

export const revisionRowSchema = z.object({
  id: z.string(),
  agent: agentSchema,
  n: z.number(),
  parentId: z.string().nullable(),
  kind: z.enum(revisionKinds),
  status: z.enum(revisionStatuses),
  title: z.string(),
  why: z.string().nullable(),
  changed: z.array(z.string()),
  shipped: z.string(),
  author: z.string(),
  cases: z.number(),
  evidence: z.unknown(),
  conflicts: z
    .array(z.object({ part: z.string(), reason: z.string() }))
    .nullable(),
  decidedBy: z.string().nullable(),
  decidedWhy: z.string().nullable(),
  decidedAt: z.number().nullable(),
  liveAt: z.number().nullable(),
  createdAt: z.number(),
  // For the advisor's drafts: how its judge found the round, and whether it ended the best.
  judged: judgedSchema,
});
export type RevisionRow = z.infer<typeof revisionRowSchema>;

export const historySchema = z.object({
  agents: z.array(
    z.object({
      agent: agentSchema,
      live: z.string().nullable(),
      revisions: z.array(revisionRowSchema),
    })
  ),
});

const time = (d: Date | null) => d?.getTime() ?? null;

/** Every agent's revisions, newest first, the live one named. */
export const loadHistory = async (db: Database) => {
  const [rows, live] = await Promise.all([
    db
      .select({
        id: promptRevision.id,
        agent: promptRevision.agent,
        n: promptRevision.n,
        parentId: promptRevision.parentId,
        kind: promptRevision.kind,
        status: promptRevision.status,
        title: promptRevision.title,
        why: promptRevision.why,
        changed: promptRevision.changed,
        shipped: promptRevision.shipped,
        author: promptRevision.author,
        cases: promptRevision.cases,
        evidence: promptRevision.evidence,
        conflicts: promptRevision.conflicts,
        decidedBy: promptRevision.decidedBy,
        decidedWhy: promptRevision.decidedWhy,
        decidedAt: promptRevision.decidedAt,
        liveAt: promptRevision.liveAt,
        createdAt: promptRevision.createdAt,
      })
      .from(promptRevision)
      .orderBy(desc(promptRevision.n))
      .limit(HISTORY * playgroundAgents.length),
    db.select().from(promptLive),
  ]);
  const advisors = [
    ...new Set(
      rows.flatMap((r) => (r.author.startsWith("adv_") ? [r.author] : []))
    ),
  ];
  const runs =
    advisors.length === 0
      ? []
      : await db
          .select({ rounds: advisorRun.rounds, best: advisorRun.bestVersionId })
          .from(advisorRun)
          .where(inArray(advisorRun.id, advisors));
  const judgedOf = (id: string) => {
    for (const run of runs) {
      const round = run.rounds.find((r) => r.versionId === id);
      if (round) {
        return {
          verdict: round.verdict,
          score: round.score,
          best: run.best === id,
        };
      }
    }
    return null;
  };
  return historySchema.parse({
    agents: playgroundAgents.map((agent) => ({
      agent,
      live: live.find((l) => l.agent === agent)?.revisionId ?? null,
      revisions: rows
        .filter((r) => r.agent === agent)
        .slice(0, HISTORY)
        .map((r) => ({
          ...r,
          cases: r.cases.length,
          decidedAt: time(r.decidedAt),
          liveAt: time(r.liveAt),
          createdAt: r.createdAt.getTime(),
          judged: r.author.startsWith("adv_") ? judgedOf(r.id) : null,
        })),
    })),
  });
};

export const revisionTextSchema = z.object({
  id: z.string(),
  n: z.number(),
  parts: z.record(z.string(), z.string()),
  // Its parent's, for the difference; null for the first.
  parent: z
    .object({
      id: z.string(),
      n: z.number(),
      parts: z.record(z.string(), z.string()),
    })
    .nullable(),
  edits: z
    .array(
      z.object({ part: z.string(), find: z.string(), replace: z.string() })
    )
    .nullable(),
  cases: z.array(z.string()),
  // What each case is about, in words, for the owner.
  caseLabels: z.record(z.string(), z.string()),
});

// A lesson rests on a few cases; D1 binds at most 100 parameters a query.
const MAX_LABELLED = 50;

/** One revision whole, beside its parent. */
export const loadRevisionText = async (db: Database, id: string) => {
  const [row] = await db
    .select()
    .from(promptRevision)
    .where(eq(promptRevision.id, id));
  if (!row) {
    return null;
  }
  const labelled = row.cases.slice(0, MAX_LABELLED);
  const labels =
    labelled.length === 0
      ? []
      : await db
          .select({ id: ownerCase.id, label: ownerCase.subjectLabel })
          .from(ownerCase)
          .where(inArray(ownerCase.id, labelled));
  const [parent] = row.parentId
    ? await db
        .select({
          id: promptRevision.id,
          n: promptRevision.n,
          parts: promptRevision.parts,
        })
        .from(promptRevision)
        .where(eq(promptRevision.id, row.parentId))
    : [];
  return revisionTextSchema.parse({
    id: row.id,
    n: row.n,
    parts: row.parts,
    parent: parent ?? null,
    edits: row.edits,
    cases: row.cases,
    caseLabels: Object.fromEntries(
      labels.flatMap((l) => (l.label ? [[l.id, l.label]] : []))
    ),
  });
};

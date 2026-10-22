import type { Database } from "@world-ledger/db";
import { document } from "@world-ledger/db/schema/ingest";
import { entity, story } from "@world-ledger/db/schema/ledger";
import {
  advisorRun,
  playgroundColumn,
  playgroundRun,
  playgroundSession,
  promptVersion,
} from "@world-ledger/db/schema/playground";
import { savePromptVersion } from "@world-ledger/store/playground/advisor";
import {
  SHIPPED_PROMPTS,
  columnConfigSchema,
  playgroundAgents,
} from "@world-ledger/store/playground/config";
import type { PlaygroundAgent } from "@world-ledger/store/playground/config";
import { and, asc, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { chunked } from "./console-audit";
import type { Page } from "./console-tables";

// The console's Playground tab (DESIGN.md §14, PLAYGROUND-PLAN.md): runs and their columns from the
// playground's index, each session's figures, and its transcript and outputs from R2. Every query
// is bounded: a page of runs, or one run's columns and sessions.

const statusSchema = z.enum(["waiting", "running", "done", "failed"]);
const subjectKindSchema = z.enum(["document", "story", "entity"]);

export const runRowSchema = z.object({
  id: z.string(),
  subjectKind: subjectKindSchema,
  subjectId: z.string(),
  subjectName: z.string().nullable(),
  status: statusSchema,
  costUsd: z.number(),
  note: z.string().nullable(),
  // "owner", "session", or the advisor's run ID.
  startedBy: z.string(),
  createdAt: z.number(),
  endedAt: z.number().nullable(),
  columns: z.array(z.object({ label: z.string(), status: statusSchema })),
});
export type RunRow = z.infer<typeof runRowSchema>;

export const runPageSchema = z.object({
  rows: z.array(runRowSchema),
  total: z.number(),
});

/** Names for subjects: a document's title, a story's title, an entity's name. */
const subjectNames = async (
  db: Database,
  subjects: { kind: string; id: string }[]
): Promise<Map<string, string | null>> => {
  const ids = (kind: string) => [
    ...new Set(subjects.filter((s) => s.kind === kind).map((s) => s.id)),
  ];
  const parts = await Promise.all([
    ...chunked(ids("document")).map((part) =>
      db
        .select({ id: document.id, name: document.title })
        .from(document)
        .where(inArray(document.id, part))
    ),
    ...chunked(ids("story")).map((part) =>
      db
        .select({ id: story.id, name: story.title })
        .from(story)
        .where(inArray(story.id, part))
    ),
    ...chunked(ids("entity")).map((part) =>
      db
        .select({ id: entity.id, name: entity.name })
        .from(entity)
        .where(inArray(entity.id, part))
    ),
  ]);
  return new Map(parts.flat().map((r) => [r.id, r.name]));
};

/** Runs, newest first, a page at a time. */
export const loadRuns = async (
  db: Database,
  page: Page
): Promise<z.infer<typeof runPageSchema>> => {
  const [runs, [total]] = await Promise.all([
    db
      .select()
      .from(playgroundRun)
      .orderBy(desc(playgroundRun.createdAt), desc(playgroundRun.id))
      .limit(page.size)
      .offset(page.page * page.size),
    db.select({ n: count() }).from(playgroundRun),
  ]);
  const columns =
    runs.length === 0
      ? []
      : await db
          .select({
            runId: playgroundColumn.runId,
            label: playgroundColumn.label,
            status: playgroundColumn.status,
          })
          .from(playgroundColumn)
          .where(
            inArray(
              playgroundColumn.runId,
              runs.map((r) => r.id)
            )
          )
          .orderBy(asc(playgroundColumn.position));
  const names = await subjectNames(
    db,
    runs.map((r) => ({ kind: r.subjectKind, id: r.subjectId }))
  );
  return {
    rows: runs.map((r) => ({
      id: r.id,
      subjectKind: r.subjectKind,
      subjectId: r.subjectId,
      subjectName: names.get(r.subjectId) ?? null,
      status: r.status,
      costUsd: r.costUsd,
      note: r.note,
      startedBy: r.startedBy,
      createdAt: r.createdAt.getTime(),
      endedAt: r.endedAt?.getTime() ?? null,
      columns: columns
        .filter((c) => c.runId === r.id)
        .map((c) => ({ label: c.label, status: c.status })),
    })),
    total: total?.n ?? 0,
  };
};

export const sessionSchema = z.object({
  id: z.string(),
  agent: z.string(),
  subjectKind: z.string(),
  subjectId: z.string(),
  subjectName: z.string().nullable(),
  model: z.string().nullable(),
  status: statusSchema,
  outcome: z.string().nullable(),
  turns: z.number(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  costUsd: z.number(),
  startedAt: z.number(),
  endedAt: z.number().nullable(),
  hasTranscript: z.boolean(),
});

export const columnSchema = z.object({
  id: z.string(),
  position: z.number(),
  label: z.string(),
  config: columnConfigSchema,
  status: statusSchema,
  outcome: z.string().nullable(),
  turns: z.number(),
  costUsd: z.number(),
  startedAt: z.number().nullable(),
  endedAt: z.number().nullable(),
  hasOutputs: z.boolean(),
  sessions: z.array(sessionSchema),
});
export type PlaygroundColumnView = z.infer<typeof columnSchema>;

export const runSchema = runRowSchema.omit({ columns: true }).extend({
  snapshotId: z.string().nullable(),
  startedBy: z.string(),
  columns: z.array(columnSchema),
});
export type RunView = z.infer<typeof runSchema>;

/** One run, its columns and every session, or null. */
export const loadRun = async (
  db: Database,
  runId: string
): Promise<RunView | null> => {
  const [run] = await db
    .select()
    .from(playgroundRun)
    .where(eq(playgroundRun.id, runId));
  if (!run) {
    return null;
  }
  const columns = await db
    .select()
    .from(playgroundColumn)
    .where(eq(playgroundColumn.runId, runId))
    .orderBy(asc(playgroundColumn.position));
  const sessions =
    columns.length === 0
      ? []
      : await db
          .select()
          .from(playgroundSession)
          .where(
            inArray(
              playgroundSession.columnId,
              columns.map((c) => c.id)
            )
          )
          .orderBy(asc(playgroundSession.startedAt));
  const names = await subjectNames(db, [
    { kind: run.subjectKind, id: run.subjectId },
    ...sessions.map((s) => ({
      kind: s.subjectKind === "document" ? "document" : s.subjectKind,
      id: s.subjectId,
    })),
  ]);
  return {
    id: run.id,
    subjectKind: run.subjectKind,
    subjectId: run.subjectId,
    subjectName: names.get(run.subjectId) ?? null,
    status: run.status,
    costUsd: run.costUsd,
    note: run.note,
    createdAt: run.createdAt.getTime(),
    endedAt: run.endedAt?.getTime() ?? null,
    snapshotId: run.snapshotId,
    startedBy: run.startedBy,
    columns: columns.map((c) => ({
      id: c.id,
      position: c.position,
      label: c.label,
      config: columnConfigSchema.parse(c.config),
      status: c.status,
      outcome: c.outcome,
      turns: c.turns,
      costUsd: c.costUsd,
      startedAt: c.startedAt?.getTime() ?? null,
      endedAt: c.endedAt?.getTime() ?? null,
      hasOutputs: c.outputsKey !== null,
      sessions: sessions
        .filter((s) => s.columnId === c.id)
        .map((s) => ({
          id: s.id,
          agent: s.agent,
          subjectKind: s.subjectKind,
          subjectId: s.subjectId,
          subjectName: s.subjectName ?? names.get(s.subjectId) ?? null,
          model: s.model,
          status: s.status,
          outcome: s.outcome,
          turns: s.turns,
          inputTokens: s.inputTokens,
          outputTokens: s.outputTokens,
          costUsd: s.costUsd,
          startedAt: s.startedAt.getTime(),
          endedAt: s.endedAt?.getTime() ?? null,
          hasTranscript: s.transcriptKey !== null,
        })),
    })),
  };
};

const PLAYGROUND_PREFIX = "playground/";

// A transcript as the column Workflow stores it: the session's turns as recorded, and its messages.
const turnSchema = z.object({
  n: z.number(),
  phase: z.string(),
  model: z.string(),
  provider: z.string().nullable(),
  effort: z.string().nullable(),
  inputTokens: z.number(),
  cachedTokens: z.number(),
  outputTokens: z.number(),
  reasoningTokens: z.number(),
  costUsd: z.number(),
  latencyMs: z.number(),
  outcome: z.string(),
  errors: z.array(z.string()).nullable(),
});

const messageSchema = z.object({
  role: z.enum(["system", "user", "assistant", "tool"]),
  content: z.string().nullish(),
  tool_calls: z
    .array(
      z.object({
        id: z.string().optional(),
        function: z.object({ name: z.string(), arguments: z.string() }),
      })
    )
    .optional(),
  tool_call_id: z.string().optional(),
});

export const transcriptSchema = z.object({
  sessionId: z.string(),
  agent: z.string(),
  subjectId: z.string(),
  status: z.string(),
  outcome: z.string(),
  turns: z.array(turnSchema),
  messages: z.array(messageSchema),
});
export type Transcript = z.infer<typeof transcriptSchema>;

// A sentence of an edition: its text with entity links as [Name](ent_…), the claims it cites, and
// how its check went.
const sentenceSchema = z.object({
  text: z.string(),
  cites: z.array(z.string()).default([]),
  check: z
    .object({
      status: z.string(),
      reason: z.string().optional(),
      before: z.string().optional(),
    })
    .optional(),
});

const editionBodySchema = z.object({
  title: z.string().optional(),
  standfirst: z.array(sentenceSchema).default([]),
  blocks: z
    .array(
      z.object({
        kind: z.string(),
        title: z.string().nullable().optional(),
        sentences: z.array(sentenceSchema).default([]),
      })
    )
    .default([]),
  profile: z.array(sentenceSchema).default([]),
  description: z.string().nullable().optional(),
});

const writtenSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  edition: z
    .object({
      revision: z.number(),
      body: editionBodySchema,
      sessionId: z.string().nullable().default(null),
    })
    .nullable(),
});
type Written = z.infer<typeof writtenSchema>;

// The reader's record, as much of it as the tab draws.
const filedSchema = z
  .object({
    read: z.object({
      entities: z.array(
        z.object({ key: z.string(), name: z.string(), type: z.string() })
      ),
      occurrences: z.array(
        z.object({
          key: z.string(),
          headline: z.string(),
          type: z.string(),
          when: z.object({ date: z.string() }).nullable().optional(),
          background: z.boolean().optional(),
        })
      ),
      claims: z.array(
        z.object({
          key: z.string(),
          occurrence: z.string(),
          proposition: z.string(),
          modality: z.string(),
          central: z.boolean().optional(),
          assertions: z.array(
            z.object({
              actor_label: z.string(),
              stance: z.string(),
              span: z.object({ text: z.string() }).optional(),
            })
          ),
        })
      ),
      relations: z
        .array(
          z.object({
            subject: z.string(),
            type: z.string(),
            object: z.string(),
            stance: z.string().optional(),
          })
        )
        .default([]),
    }),
    file: z.object({
      entities: z.array(
        z.object({
          key: z.string(),
          decision: z.string(),
          ref: z.string().optional(),
        })
      ),
      occurrences: z.array(
        z.object({
          key: z.string(),
          decision: z.string(),
          event: z.string().optional(),
        })
      ),
      claims: z.array(
        z.object({
          key: z.string(),
          decision: z.string(),
          claim: z.string().optional(),
        })
      ),
    }),
  })
  .nullable();

export const outputsSchema = z.object({
  receipt: z.unknown(),
  filed: filedSchema,
  stories: z.array(writtenSchema),
  entities: z.array(writtenSchema),
});
export type Outputs = z.infer<typeof outputsSchema>;

/** A column's outputs or a session's transcript, as stored; only the playground's own objects. */
const loadPlaygroundObject = async (
  db: Database,
  readObject: (key: string) => Promise<string | null>,
  what: { columnId: string } | { sessionId: string }
): Promise<unknown> => {
  const [row] =
    "columnId" in what
      ? await db
          .select({ key: playgroundColumn.outputsKey })
          .from(playgroundColumn)
          .where(eq(playgroundColumn.id, what.columnId))
      : await db
          .select({ key: playgroundSession.transcriptKey })
          .from(playgroundSession)
          .where(eq(playgroundSession.id, what.sessionId));
  if (!row?.key?.startsWith(PLAYGROUND_PREFIX)) {
    return null;
  }
  const text = await readObject(row.key);
  return text === null ? null : (JSON.parse(text) as unknown);
};

export const promptVersionSchema = z.object({
  id: z.string(),
  agent: z.string(),
  name: z.string(),
  parent: z.string(),
  parts: z.record(z.string(), z.string()),
  author: z.string(),
  reason: z.string().nullable(),
  createdAt: z.number(),
  // For the advisor's versions: how its judge found the round, and whether it ended the best.
  judged: z
    .object({
      verdict: z.enum(["better", "same", "worse"]).nullable(),
      score: z.number().nullable(),
      best: z.boolean(),
    })
    .nullable()
    .default(null),
});

const RECENT_VERSIONS = 100;

/** Each agent's shipped prompts, and the saved versions, newest first. */
export const loadPrompts = async (db: Database) => {
  const versions = await db
    .select()
    .from(promptVersion)
    .orderBy(desc(promptVersion.createdAt))
    .limit(RECENT_VERSIONS);
  const advisors = [
    ...new Set(
      versions.flatMap((v) => (v.author.startsWith("adv_") ? [v.author] : []))
    ),
  ];
  const runs =
    advisors.length === 0
      ? []
      : await db
          .select({
            rounds: advisorRun.rounds,
            best: advisorRun.bestVersionId,
          })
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
  return {
    shipped: SHIPPED_PROMPTS,
    versions: versions.map((v) => ({
      ...v,
      createdAt: v.createdAt.getTime(),
      judged: v.author.startsWith("adv_") ? judgedOf(v.id) : null,
    })),
  };
};

export const savePromptSchema = z.object({
  agent: z.enum(playgroundAgents as [string, ...string[]]),
  name: z.string().min(1).max(80),
  parts: z.record(z.string(), z.string().max(60_000)),
  reason: z.string().max(500).nullable(),
});

export const savePrompt = async (
  db: Database,
  author: string,
  input: z.infer<typeof savePromptSchema>
) => {
  const { id } = await savePromptVersion(db, {
    ...input,
    agent: input.agent as PlaygroundAgent,
    author,
  });
  return { id };
};

const SUBJECT_LIMIT = 12;
const escapeLike = (text: string) => text.replaceAll(/[%_\\]/gu, "\\$&");

/** Stories or entities by name, for a run's subject. */
export const findSubjects = (
  db: Database,
  kind: "story" | "entity",
  q: string
) => {
  const pattern = `%${escapeLike(q.trim())}%`;
  return kind === "story"
    ? db
        .select({ id: story.id, name: story.title })
        .from(story)
        .where(
          and(
            isNull(story.mergedInto),
            sql`${story.title} like ${pattern} escape '\\'`
          )
        )
        .orderBy(desc(story.updatedAt))
        .limit(SUBJECT_LIMIT)
    : db
        .select({ id: entity.id, name: entity.name })
        .from(entity)
        .where(
          and(
            isNull(entity.mergedInto),
            sql`${entity.name} like ${pattern} escape '\\'`
          )
        )
        .orderBy(desc(entity.updatedAt))
        .limit(SUBJECT_LIMIT);
};

/**
 * Only what the column's own editors wrote: a subject whose newest edition came with the snapshot
 * was not written here. Columns written before 22 Oct kept the snapshot's editions too.
 */
const ownEditions = (written: Written[], own: ReadonlySet<string>) =>
  written.map((w) =>
    w.edition && !own.has(w.edition.sessionId ?? "")
      ? { ...w, edition: null }
      : w
  );

export const loadOutputs = async (
  db: Database,
  readObject: (key: string) => Promise<string | null>,
  columnId: string
): Promise<Outputs | null> => {
  const raw = await loadPlaygroundObject(db, readObject, { columnId });
  if (raw === null || typeof raw !== "object") {
    return null;
  }
  // A filing in a shape the tab does not draw is left out rather than failing the whole column.
  const filed = filedSchema.safeParse("filed" in raw ? raw.filed : null);
  const sessions = await db
    .select({ id: playgroundSession.id })
    .from(playgroundSession)
    .where(eq(playgroundSession.columnId, columnId));
  const own = new Set(sessions.map((s) => s.id));
  const outputs = outputsSchema.parse({ ...raw, filed: filed.data ?? null });
  return {
    ...outputs,
    stories: ownEditions(outputs.stories, own),
    entities: ownEditions(outputs.entities, own),
  };
};

export const loadTranscript = async (
  db: Database,
  readObject: (key: string) => Promise<string | null>,
  sessionId: string
): Promise<Transcript | null> => {
  const raw = await loadPlaygroundObject(db, readObject, { sessionId });
  return raw === null ? null : transcriptSchema.parse(raw);
};

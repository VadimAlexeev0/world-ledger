import type { Database } from "@world-ledger/db";
import { source } from "@world-ledger/db/schema/ingest";
import {
  agentSession,
  correction,
  marker,
} from "@world-ledger/db/schema/ledger";
import { isRenamed } from "@world-ledger/store/topic-names";
import { and, count, desc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";

import {
  appliedDiff,
  auditStatusSchema,
  chunked,
  diffSchema,
  loadAuditStatus,
  nameRefs,
  proposalOf,
  ref,
  refSchema,
  refsOf,
} from "./console-audit";
import type { Diff } from "./console-audit";
import type { Page } from "./console-tables";

// The console's Quality tab (DESIGN.md §13.3): the auditor's proposals and its last scores, what the
// agents flagged for a second look, and the corrections made, a page at a time. The header, the
// Overview and the other tables are in console-status.ts and console-tables.ts.

// The auditor's proposals that wait: the newest this many.
const RECENT = 50;

export const correctionRowSchema = z.object({
  id: z.string(),
  subject: refSchema,
  action: z.string(),
  status: z.string(),
  author: z.string(),
  // The agent that made it ("auditor"), or null for the owner.
  agent: z.string().nullable(),
  reason: z.string().nullable(),
  // What an applied audit edit changed.
  diff: diffSchema.nullable(),
  // Undo reverses a record's standing correction: the newest applied one not yet undone.
  undoable: z.boolean(),
  undone: z.boolean(),
  at: z.number(),
});

/** An auditor's finding it would not apply itself, for the owner to read (approval comes later). */
export const proposalRowSchema = z.object({
  id: z.string(),
  subject: refSchema,
  check: z.string(),
  note: z.string(),
  diff: diffSchema.nullable(),
  at: z.number(),
});

export const markerRowSchema = z.object({
  id: z.string(),
  subject: refSchema,
  kind: z.string(),
  origin: z.string(),
  reason: z.string(),
  priority: z.number(),
  at: z.number(),
});

const undoesSchema = z.object({ undoes: z.string() });

/** Which rows stand (the one an undo would reverse, per record) and which were undone. */
const standingOf = (
  rows: {
    id: string;
    subjectKind: string;
    subjectId: string;
    action: string;
    status: string;
    payload: unknown;
  }[]
) => {
  const undone = new Set(
    rows.flatMap((r) => {
      const p = undoesSchema.safeParse(r.payload);
      return r.action === "undo" && p.success ? [p.data.undoes] : [];
    })
  );
  const standing = new Set<string>();
  const seen = new Set<string>();
  for (const r of rows) {
    const key = `${r.subjectKind}:${r.subjectId}`;
    const counts =
      r.status === "applied" && r.action !== "undo" && !undone.has(r.id);
    if (counts && !seen.has(key)) {
      seen.add(key);
      standing.add(r.id);
    }
  }
  return { standing, undone };
};

// An approved merge or move is final: no undo reverses it.
const FINAL = new Set(["merge", "move"]);

/** What an edit changed: an auditor's applied record or approved proposal, or a topic's names. */
const diffOf = (action: string, payload: unknown): Diff | null => {
  if (action === "rename") {
    return isRenamed(payload)
      ? {
          kind: "rename",
          before: payload.renamed.from,
          after: payload.renamed.to,
        }
      : null;
  }
  return action === "audit_edit" || action === "hide"
    ? (appliedDiff(payload) ?? proposalOf(payload)?.diff ?? null)
    : null;
};

/** Every correction of the given records, to tell which of a page's rows stand. */
const correctionsOf = async (
  db: Database,
  subjects: { kind: string; id: string }[]
) => {
  const kinds = [...new Set(subjects.map((r) => r.kind))];
  const parts = await Promise.all(
    kinds.flatMap((kind) =>
      chunked([
        ...new Set(subjects.filter((r) => r.kind === kind).map((r) => r.id)),
      ]).map((ids) =>
        db
          .select()
          .from(correction)
          .where(
            and(
              eq(correction.subjectKind, kind as never),
              inArray(correction.subjectId, ids),
              ne(correction.status, "proposed")
            )
          )
      )
    )
  );
  return parts
    .flat()
    .toSorted(
      (a, b) =>
        b.createdAt.getTime() - a.createdAt.getTime() ||
        b.id.localeCompare(a.id)
    );
};

export const correctionPageSchema = z.object({
  rows: z.array(correctionRowSchema),
  total: z.number(),
});

/**
 * Corrections, newest first, a page at a time. Whether a row stands (the one an undo would reverse)
 * depends on its record's newer corrections, which may sit on an earlier page, so it is judged
 * from all of the page's records' corrections.
 */
export const loadCorrections = async (
  db: Database,
  page: Page
): Promise<z.infer<typeof correctionPageSchema>> => {
  const where = ne(correction.status, "proposed");
  const [rows, [total]] = await Promise.all([
    db
      .select({ row: correction, agent: agentSession.agent })
      .from(correction)
      .leftJoin(agentSession, eq(agentSession.id, correction.author))
      .where(where)
      .orderBy(desc(correction.createdAt), desc(correction.id))
      .limit(page.size)
      .offset(page.page * page.size),
    db.select({ n: count() }).from(correction).where(where),
  ]);
  const related = await correctionsOf(
    db,
    rows.map((r) => ({ kind: r.row.subjectKind, id: r.row.subjectId }))
  );
  const { standing, undone } = standingOf(related);
  const corrections = rows.map(({ row: c, agent }) => {
    const diff = diffOf(c.action, c.payload);
    return {
      id: c.id,
      subject: ref(c.subjectKind, c.subjectId),
      action: c.action,
      status: c.status,
      author: c.author,
      agent,
      reason: c.reason,
      diff,
      undoable: standing.has(c.id) && !FINAL.has(diff?.kind ?? ""),
      undone: undone.has(c.id),
      at: c.createdAt.getTime(),
    };
  });
  await nameRefs(
    db,
    corrections.flatMap((c) => [c.subject, ...refsOf(c.diff)])
  );
  return { rows: corrections, total: total?.n ?? 0 };
};

const loadProposals = async (db: Database) => {
  const rows = await db
    .select()
    .from(correction)
    .where(eq(correction.status, "proposed"))
    .orderBy(desc(correction.createdAt), desc(correction.id))
    .limit(RECENT);
  const proposals = rows.flatMap((c) => {
    const proposal = proposalOf(c.payload);
    return proposal
      ? [
          {
            id: c.id,
            subject: ref(c.subjectKind, c.subjectId),
            ...proposal,
            at: c.createdAt.getTime(),
          },
        ]
      : [];
  });
  await nameRefs(
    db,
    proposals.flatMap((p) => [p.subject, ...refsOf(p.diff)])
  );
  return proposals;
};

export const markerPageSchema = z.object({
  rows: z.array(markerRowSchema),
  total: z.number(),
});

/** What the agents flagged and is still open, most urgent first, a page at a time. */
export const loadMarkers = async (
  db: Database,
  page: Page
): Promise<z.infer<typeof markerPageSchema>> => {
  const where = eq(marker.status, "open");
  const [rows, [total]] = await Promise.all([
    db
      .select()
      .from(marker)
      .where(where)
      .orderBy(marker.priority, desc(marker.createdAt), desc(marker.id))
      .limit(page.size)
      .offset(page.page * page.size),
    db.select({ n: count() }).from(marker).where(where),
  ]);
  const markers = rows.map((m) => ({
    id: m.id,
    subject: ref(m.subjectKind, m.subjectId),
    kind: m.kind,
    origin: m.origin,
    reason: m.reason,
    priority: m.priority,
    at: m.createdAt.getTime(),
  }));
  await nameRefs(
    db,
    markers.map((m) => m.subject)
  );
  return { rows: markers, total: total?.n ?? 0 };
};

export const qualitySchema = z.object({
  audit: auditStatusSchema,
  proposals: z.array(proposalRowSchema),
  markers: markerPageSchema,
  corrections: correctionPageSchema,
});
export type Quality = z.infer<typeof qualitySchema>;

/** The Quality tab: audits, proposals, flags and corrections. */
export const loadQuality = async (
  db: Database,
  pages: { markers: Page; corrections: Page }
): Promise<Quality> => {
  const [audit, proposals, markers, corrections] = await Promise.all([
    loadAuditStatus(db),
    loadProposals(db),
    loadMarkers(db, pages.markers),
    loadCorrections(db, pages.corrections),
  ]);
  return { audit, proposals, markers, corrections };
};

/** Pauses a source's discovery, or resumes it; capture of what it already found goes on. */
export const setSourcePaused = (db: Database, id: string, paused: boolean) =>
  db.update(source).set({ paused }).where(eq(source.id, id));

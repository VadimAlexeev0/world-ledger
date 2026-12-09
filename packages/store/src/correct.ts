import type { Database } from "@world-ledger/db";
import { change, correction } from "@world-ledger/db/schema/ledger";
import { newId } from "@world-ledger/domain/ids";
import type { SubjectKind, Visibility } from "@world-ledger/domain/vocabulary";
import { eq, sql } from "drizzle-orm";

import { undoAuditEdit } from "./audit/undo";
import {
  correctionLine,
  withdrawLine,
  withdrawnEventHeadline,
} from "./correction-lines";
import { runBatch } from "./statements";
import type { Statement } from "./statements";
import { isRenamed, renameTopic, undoRename } from "./topic-names";
import type { Renamed } from "./topic-names";

// Owner and auditor corrections (architecture.md §3; product.md §3.12): hide or delete a record,
// rename a topic, or undo the latest correction of one. One D1 batch sets the record's visibility
// and appends the correction and its change row, keyed so a replay writes nothing. A hidden record
// still counts toward standings; a deleted one counts nowhere.

export const correctableKinds = [
  "story",
  "event",
  "claim",
  "assertion",
  "entity",
  "relation",
  "topic",
] as const satisfies readonly SubjectKind[];
export type CorrectableKind = (typeof correctableKinds)[number];

export interface CorrectionRequest {
  // The caller's idempotency key: the same key never writes twice.
  key: string;
  // A user ID for the owner, a session ID for the auditor.
  author: string;
  subject: { kind: CorrectableKind; id: string };
  action: "hide" | "delete" | "undo" | "rename";
  reason: string | null;
  // A rename's new name; topics only.
  name?: string;
}

export interface CorrectionReceipt {
  seq: number;
  correction: string;
  visibility: Visibility;
  // The subject, and for anything inside a story, its story: what an editor should look at again.
  touched: Partial<Record<SubjectKind, string[]>>;
  replayed: boolean;
}

export type CorrectionOutcome =
  | { receipt: CorrectionReceipt }
  | { invalid: string[] };

export const correctionKey = (key: string): string => `correct:${key}`;

interface Before {
  before: Visibility;
  // The correction's line in the feed, for an event withdrawn: an undo takes it away.
  feedEntryId?: string;
}
interface Undoes {
  undoes: string;
}

const TARGET: Record<CorrectionRequest["action"], Visibility | null> = {
  hide: "hidden",
  delete: "deleted",
  undo: null,
  rename: null,
};

// A topic is always in view: it is renamed, never hidden. An assertion is never merged.
const subjectRow = (db: Database, kind: CorrectableKind, id: string) => {
  if (kind === "topic") {
    return db.get<{ visibility: Visibility; merged: string | null }>(
      sql`select 'visible' as visibility, null as merged from topic where id = ${id}`
    );
  }
  return db.get<{ visibility: Visibility; merged: string | null }>(
    kind === "assertion"
      ? sql`select visibility, null as merged from assertion where id = ${id}`
      : sql`select visibility, merged_into as merged from ${sql.identifier(kind)}
          where id = ${id}`
  );
};

/** The story a record sits in, when it sits in one. */
export const storyOf = async (
  db: Database,
  kind: CorrectableKind,
  id: string
): Promise<string | null> => {
  const queries: Partial<Record<CorrectableKind, ReturnType<typeof sql>>> = {
    story: sql`select ${id} as story`,
    event: sql`select story_id as story from event where id = ${id}`,
    claim: sql`select e.story_id as story from claim c join event e on e.id = c.event_id where c.id = ${id}`,
    assertion: sql`select e.story_id as story from assertion a join claim c on c.id = a.claim_id
      join event e on e.id = c.event_id where a.id = ${id}`,
  };
  const query = queries[kind];
  if (!query) {
    return null;
  }
  const row = await db.get<{ story: string | null }>(query);
  return row?.story ?? null;
};

const replayed = async (
  db: Database,
  key: string
): Promise<CorrectionReceipt | null> => {
  const [row] = await db
    .select({
      seq: change.seq,
      touched: change.touched,
      receipt: change.receipt,
    })
    .from(change)
    .where(eq(change.key, correctionKey(key)))
    .limit(1);
  if (!row) {
    return null;
  }
  const id = row.receipt?.ids.correction ?? "";
  const [kept] = await db
    .select({ kind: correction.subjectKind, subject: correction.subjectId })
    .from(correction)
    .where(eq(correction.id, id))
    .limit(1);
  const now = kept
    ? await subjectRow(db, kept.kind as CorrectableKind, kept.subject)
    : undefined;
  return {
    seq: row.seq,
    correction: id,
    visibility: now?.visibility ?? "visible",
    touched: row.touched,
    replayed: true,
  };
};

interface Latest {
  id: string;
  action: string;
  payload: unknown;
}

/** The subject's latest correction that has not been undone, if any. */
const latestStanding = async (
  db: Database,
  kind: CorrectableKind,
  id: string
): Promise<Latest | null> => {
  const rows = await db.all<Latest & { payload: string | null }>(sql`
    select id, action, payload from correction
    where subject_kind = ${kind} and subject_id = ${id} and status = 'applied'
    order by created_at desc, id desc`);
  const undone = new Set(
    rows.flatMap((r) => {
      const p = r.payload ? (JSON.parse(r.payload) as Partial<Undoes>) : {};
      return r.action === "undo" && p.undoes ? [p.undoes] : [];
    })
  );
  const standing = rows.find((r) => r.action !== "undo" && !undone.has(r.id));
  return standing
    ? {
        id: standing.id,
        action: standing.action,
        payload: standing.payload ? JSON.parse(standing.payload) : null,
      }
    : null;
};

type Planned =
  | {
      visibility: Visibility;
      payload: Before | Undoes | Renamed;
      statements?: Statement[];
      // Stories the correction changed beside its subject's, which go back to their editors.
      stories?: string[];
    }
  | { invalid: string[] };

/** A topic's new name. */
const planRename = async (
  db: Database,
  request: CorrectionRequest,
  current: Visibility
): Promise<Planned> => {
  const { kind, id } = request.subject;
  if (kind !== "topic") {
    return { invalid: [`only a topic is renamed, not a ${kind}`] };
  }
  const renamed = await renameTopic(db, id, request.name ?? "");
  return "invalid" in renamed
    ? renamed
    : {
        visibility: current,
        payload: renamed.payload,
        statements: renamed.statements,
      };
};

/** A record hidden or deleted. */
const planHide = async (
  db: Database,
  request: CorrectionRequest,
  current: Visibility,
  target: Visibility
): Promise<Planned> => {
  const { kind, id } = request.subject;
  if (kind === "topic") {
    return { invalid: [`topic ${id} cannot be hidden or deleted; rename it`] };
  }
  if (current === target || current === "deleted") {
    return { invalid: [`${kind} ${id} is already ${current}`] };
  }
  // An event a reader saw leaves with a line in its story's feed (design.md §3). A claim's effect
  // shows in the story's next edition; a story taken down has no page to carry the line.
  const withdrawn =
    kind === "event" && current === "visible"
      ? await withdrawnEventHeadline(db, id)
      : null;
  const line = withdrawn ? correctionLine(db, withdrawn) : null;
  return {
    visibility: target,
    payload: {
      before: current,
      ...(line ? { feedEntryId: line.id } : {}),
    },
    ...(line
      ? {
          statements: [
            db.run(sql`update ${sql.identifier(kind)} set visibility = ${target}
              where id = ${id}`) as Statement,
            line.statement,
          ],
        }
      : {}),
  };
};

/** The record's standing correction reversed. */
const planUndo = async (
  db: Database,
  request: CorrectionRequest,
  current: Visibility
): Promise<Planned> => {
  const { kind, id } = request.subject;
  const latest = await latestStanding(db, kind, id);
  if (latest?.action === "rename" && isRenamed(latest.payload)) {
    return {
      visibility: current,
      payload: { undoes: latest.id },
      statements: [undoRename(db, id, latest.payload)],
    };
  }
  if (latest?.action === "audit_edit") {
    // An auditor's applied edit: its own statements restore what it changed.
    const undo = await undoAuditEdit(db, latest.payload);
    return "invalid" in undo
      ? undo
      : {
          visibility: current,
          payload: { undoes: latest.id },
          statements: undo.statements,
          ...(undo.stories ? { stories: undo.stories } : {}),
        };
  }
  const undone = latest?.payload as Partial<Before> | null;
  const before = undone?.before;
  if (!(latest && before)) {
    return { invalid: [`${kind} ${id} has no correction to undo`] };
  }
  return {
    visibility: before,
    payload: { undoes: latest.id },
    // The correction never stood, so its feed line goes too.
    ...(undone.feedEntryId
      ? {
          statements: [
            db.run(sql`update ${sql.identifier(kind)} set visibility = ${before}
              where id = ${id}`) as Statement,
            withdrawLine(db, undone.feedEntryId),
          ],
        }
      : {}),
  };
};

/** What the correction does, or why it cannot. */
const plan = (
  db: Database,
  request: CorrectionRequest,
  current: Visibility
): Promise<Planned> => {
  if (request.action === "rename") {
    return planRename(db, request, current);
  }
  const target = TARGET[request.action];
  return target
    ? planHide(db, request, current, target)
    : planUndo(db, request, current);
};

/**
 * Hides, deletes or undoes, as one batch: the subject's visibility, the correction, the change row.
 * Called by the Ledger writer for the owner's tools and the auditor's safe fixes.
 */
export const correct = async (
  db: Database,
  request: CorrectionRequest
): Promise<CorrectionOutcome> => {
  const first = await replayed(db, request.key);
  if (first) {
    return { receipt: first };
  }
  const { kind, id } = request.subject;
  const row = await subjectRow(db, kind, id);
  if (!row) {
    return { invalid: [`no ${kind} ${id}`] };
  }
  if (row.merged) {
    return {
      invalid: [
        `${kind} ${id} was merged into ${row.merged}; correct that one`,
      ],
    };
  }
  const planned = await plan(db, request, row.visibility);
  if ("invalid" in planned) {
    return planned;
  }
  const story = await storyOf(db, kind, id);
  const stories = [
    ...new Set([
      ...(story && kind !== "story" ? [story] : []),
      ...(planned.stories ?? []),
    ]),
  ].filter((s) => !(kind === "story" && s === id));
  const touched: Partial<Record<SubjectKind, string[]>> = {
    [kind]: kind === "story" ? [id, ...stories] : [id],
    ...(kind !== "story" && stories.length > 0 ? { story: stories } : {}),
  };
  const correctionId = newId("cor");
  const statements: Statement[] = [
    ...(planned.statements ?? [
      db.run(sql`update ${sql.identifier(kind)} set visibility = ${planned.visibility}
        where id = ${id}`) as Statement,
    ]),
    db.insert(correction).values({
      id: correctionId,
      subjectKind: kind,
      subjectId: id,
      action: request.action,
      payload: planned.payload,
      status: "applied",
      author: request.author,
      reason: request.reason,
      decidedAt: new Date(),
    }) as Statement,
    db.insert(change).values({
      kind: "correct",
      actor: request.author,
      key: correctionKey(request.key),
      touched,
      receipt: { ids: { correction: correctionId }, impact: {} },
    }) as Statement,
  ];
  await runBatch(db, statements);
  const done = await replayed(db, request.key);
  if (!done) {
    throw new Error("the correction was written but its change row is missing");
  }
  return { receipt: { ...done, replayed: false } };
};

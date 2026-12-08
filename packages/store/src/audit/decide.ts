import type { Database } from "@world-ledger/db";
import { change } from "@world-ledger/db/schema/ledger";
import type { ResolvedFix } from "@world-ledger/domain/contracts/audit";
import type { SubjectKind, Visibility } from "@world-ledger/domain/vocabulary";
import { eq, sql } from "drizzle-orm";

import { storyOf } from "../correct";
import type { CorrectableKind } from "../correct";
import { correctionLine, withdrawnEventHeadline } from "../correction-lines";
import {
  eventMergeStatements,
  sameAsStatements,
  storyMergeStatements,
} from "../editing/edit";
import { mergeStatements, relationsAround } from "../profile/apply";
import { planEntityMerge } from "../profile/plan";
import { runBatch } from "../statements";
import type { Statement } from "../statements";

// The owner's decision on an auditor's proposal (AGENT-LOOP-PLAN.md §6.4): approved, its exact edit
// is written with the same statements the editors' merges use, in one batch; rejected, it is only
// marked. A hide approved becomes an applied hide that `correct` can undo; a merge or move cannot
// be undone, which is why it waited for the owner. Keyed, so a replay writes nothing.

export interface DecisionRequest {
  key: string;
  // The owner's user ID.
  author: string;
  correctionId: string;
  decision: "approve" | "reject";
}

export interface DecisionReceipt {
  seq: number;
  touched: Partial<Record<SubjectKind, string[]>>;
  replayed: boolean;
}

export type DecisionOutcome =
  | { receipt: DecisionReceipt }
  | { invalid: string[] };

const decisionKey = (key: string) => `decide:${key}`;

interface ProposalRow {
  id: string;
  subjectKind: CorrectableKind;
  subjectId: string;
  status: string;
  payload: string | null;
}

const replayed = async (
  db: Database,
  key: string
): Promise<DecisionReceipt | null> => {
  const [row] = await db
    .select({ seq: change.seq, touched: change.touched })
    .from(change)
    .where(eq(change.key, decisionKey(key)))
    .limit(1);
  return row ? { seq: row.seq, touched: row.touched, replayed: true } : null;
};

export const live = async (db: Database, kind: string, id: string) => {
  const row = await db.get<{
    merged: string | null;
    visibility: Visibility;
  }>(sql`
    select merged_into as merged, visibility from ${sql.identifier(kind)} where id = ${id}`);
  return row && row.merged === null && row.visibility !== "deleted"
    ? row
    : null;
};

const run = (db: Database, query: ReturnType<typeof sql>) =>
  db.run(query) as Statement;

export type Approval =
  | {
      statements: Statement[];
      touched: Partial<Record<SubjectKind, string[]>>;
      payload?: unknown;
    }
  | { invalid: string[] };

type FixOf<K extends ResolvedFix["kind"]> = Extract<ResolvedFix, { kind: K }>;

const recordMerge = (db: Database, fix: FixOf<"merge">): Statement[] => {
  if (fix.record === "claim") {
    return sameAsStatements(db, { claimId: fix.fromId, otherId: fix.intoId });
  }
  if (fix.record === "event") {
    return eventMergeStatements(db, { fromId: fix.fromId, intoId: fix.intoId });
  }
  return storyMergeStatements(db, fix.fromId, fix.intoId);
};

// Readers see duplicates combined (DESIGN.md §3): an event by the headline it keeps, a story by
// one plain line. Claims merged show only in the story's next edition, so they get no line.
const duplicateLine = async (
  db: Database,
  fix: FixOf<"merge">,
  story: string
): Promise<Statement[]> => {
  if (fix.record === "story") {
    return [
      correctionLine(db, {
        storyId: story,
        headline: "A duplicate story was combined into this one",
      }).statement,
    ];
  }
  if (fix.record !== "event") {
    return [];
  }
  const kept = await db.get<{ headline: string }>(sql`
    select headline from event where id = ${fix.intoId}`);
  return kept
    ? [
        correctionLine(db, {
          storyId: story,
          headline: `Duplicate combined: ${kept.headline}`,
        }).statement,
      ]
    : [];
};

const approveMerge = async (
  db: Database,
  fix: FixOf<"merge">,
  now: Date
): Promise<Approval> => {
  const [from, into] = await Promise.all([
    live(db, fix.record, fix.fromId),
    live(db, fix.record, fix.intoId),
  ]);
  if (!(from && into) || fix.fromId === fix.intoId) {
    return {
      invalid: [
        `${fix.fromId} or ${fix.intoId} is no longer live, or they are one`,
      ],
    };
  }
  if (fix.record === "entity") {
    const relations = await relationsAround(db, [fix.fromId, fix.intoId]);
    const own = [...relations.values()].filter(
      (r) =>
        (r.subjectId === fix.fromId || r.objectId === fix.fromId) &&
        r.mergedInto === null &&
        r.visibility !== "deleted"
    );
    const { plan } = planEntityMerge(
      fix.fromId,
      fix.intoId,
      relations.values(),
      own
    );
    return {
      statements: mergeStatements(db, plan, now),
      touched: { entity: [fix.intoId] },
    };
  }
  const story = await storyOf(db, fix.record, fix.intoId);
  return {
    statements: [
      ...recordMerge(db, fix),
      ...(story ? await duplicateLine(db, fix, story) : []),
    ],
    touched: {
      [fix.record]: [fix.intoId],
      ...(story ? { story: [story] } : {}),
    },
  };
};

const approveRelink = async (
  db: Database,
  fix: FixOf<"relink">
): Promise<Approval> => {
  const [a, b] = await Promise.all([
    live(db, "claim", fix.claimId),
    live(db, "claim", fix.otherId),
  ]);
  if (!(a && b)) {
    return { invalid: ["one of the claims is no longer live"] };
  }
  const story = await storyOf(db, "claim", fix.otherId);
  return {
    statements:
      fix.relation === "same_as"
        ? sameAsStatements(db, { claimId: fix.claimId, otherId: fix.otherId })
        : [
            run(
              db,
              sql`insert or ignore into claim_relation (claim_id, other_claim_id, kind)
                values (${fix.claimId}, ${fix.otherId}, ${fix.relation})`
            ),
          ],
    touched: { claim: [fix.otherId], ...(story ? { story: [story] } : {}) },
  };
};

const approveMove = async (
  db: Database,
  fix: FixOf<"move">
): Promise<Approval> => {
  const [claimLive, eventLive] = await Promise.all([
    live(db, "claim", fix.claimId),
    live(db, "event", fix.eventId),
  ]);
  if (!(claimLive && eventLive)) {
    return { invalid: ["the claim or the event is no longer live"] };
  }
  const stories = await Promise.all([
    storyOf(db, "claim", fix.claimId),
    storyOf(db, "event", fix.eventId),
  ]);
  return {
    statements: [
      run(
        db,
        sql`update claim set event_id = ${fix.eventId} where id = ${fix.claimId}`
      ),
    ],
    touched: {
      claim: [fix.claimId],
      story: [...new Set(stories.filter((s): s is string => Boolean(s)))],
    },
  };
};

const approveHide = async (
  db: Database,
  fix: FixOf<"hide">
): Promise<Approval> => {
  const { kind, id } = fix.subject;
  const row = await live(db, kind, id);
  if (!row || row.visibility === "hidden") {
    return { invalid: [`${kind} ${id} is gone or already hidden`] };
  }
  const story = await storyOf(db, kind as CorrectableKind, id);
  // An event a reader saw leaves with a line in its story's feed, as an owner's hide does.
  const withdrawn =
    kind === "event" && row.visibility === "visible"
      ? await withdrawnEventHeadline(db, id)
      : null;
  const line = withdrawn ? correctionLine(db, withdrawn) : null;
  return {
    statements: [
      run(
        db,
        sql`update ${sql.identifier(kind)} set visibility = 'hidden' where id = ${id}`
      ),
      ...(line ? [line.statement] : []),
    ],
    touched: {
      [kind]: [id],
      ...(story && kind !== "story" ? { story: [story] } : {}),
    },
    // What `correct` restores on an undo, and the line it takes away.
    payload: {
      before: row.visibility,
      ...(line ? { feedEntryId: line.id } : {}),
    },
  };
};

/** The statements of an approved fix, and what they touch; or why it no longer holds. */
export const approval = (
  db: Database,
  fix: ResolvedFix,
  now: Date
): Promise<Approval> => {
  switch (fix.kind) {
    case "merge": {
      return approveMerge(db, fix, now);
    }
    case "relink": {
      return approveRelink(db, fix);
    }
    case "move": {
      return approveMove(db, fix);
    }
    case "hide": {
      return approveHide(db, fix);
    }
    default: {
      return Promise.resolve({
        invalid: ["this proposal holds no edit to approve"],
      });
    }
  }
};

export const decideProposal = async (
  db: Database,
  request: DecisionRequest,
  now = new Date()
): Promise<DecisionOutcome> => {
  const first = await replayed(db, request.key);
  if (first) {
    return { receipt: first };
  }
  const [row] = await db.all<ProposalRow>(sql`
    select id, subject_kind as subjectKind, subject_id as subjectId, status, payload
    from correction where id = ${request.correctionId}`);
  if (!row) {
    return { invalid: [`no correction ${request.correctionId}`] };
  }
  if (row.status !== "proposed") {
    return { invalid: [`correction ${row.id} is ${row.status}, not proposed`] };
  }
  const proposal = row.payload
    ? (JSON.parse(row.payload) as { fix?: ResolvedFix | null })
    : {};
  const decided =
    request.decision === "reject" || !proposal.fix
      ? { statements: [], touched: {} }
      : await approval(db, proposal.fix, now);
  if ("invalid" in decided) {
    return decided;
  }
  const status = request.decision === "approve" ? "applied" : "rejected";
  const payload =
    decided.payload === undefined
      ? row.payload
      : JSON.stringify({ ...proposal, ...(decided.payload as object) });
  await runBatch(db, [
    ...decided.statements,
    run(
      db,
      sql`update correction set status = ${status}, payload = ${payload},
        decided_at = ${now.getTime()} where id = ${row.id}`
    ),
    db.insert(change).values({
      kind: "decide",
      actor: request.author,
      key: decisionKey(request.key),
      touched: decided.touched,
      receipt: { ids: { correction: row.id }, impact: {} },
    }) as Statement,
  ]);
  const done = await replayed(db, request.key);
  if (!done) {
    throw new Error("the decision was written but its change row is missing");
  }
  return { receipt: { ...done, replayed: false } };
};

import type { Database } from "@world-ledger/db";
import { change, correction } from "@world-ledger/db/schema/ledger";
import type {
  ResolvedFix,
  SentencePlace,
} from "@world-ledger/domain/contracts/audit";
import { DESCRIPTION_MAX_CHARS } from "@world-ledger/domain/contracts/check-profile";
import type { RelinkKind } from "@world-ledger/domain/contracts/editor";
import { evidenceByClaim } from "@world-ledger/domain/contracts/settle-judge";
import type { EditionSentence } from "@world-ledger/domain/contracts/story";
import { evidenceKey } from "@world-ledger/domain/evidence";
import { newId } from "@world-ledger/domain/ids";
import type {
  EntityType,
  SubjectKind,
  TrustLabel,
} from "@world-ledger/domain/vocabulary";
import { eq, sql } from "drizzle-orm";

import { storyOf } from "../correct";
import { correctionLine } from "../correction-lines";
import { loadStoryView } from "../editing/view";
import { runBatch } from "../statements";
import type { Statement } from "../statements";
import { currentEdition, patched, reasonOf } from "./apply";
import type { AppliedAuditEdit } from "./apply";
import { approval, live } from "./decide";
import type { Approval, DecisionReceipt } from "./decide";

// The owner's precise corrections (learning.md §4): the auditor's checked fixes, written with
// the same statements, and two of the owner's own, an assertion's speaker and a claim's trust
// label. Each is applied at once beside an applied correction row, which `correct` can undo where
// the edit allows (a merge and a move cannot be). Keyed, so a replay writes nothing.

export type OwnerFix =
  | {
      kind: "merge";
      record: "claim" | "event" | "story" | "entity";
      fromId: string;
      intoId: string;
    }
  | { kind: "move"; claimId: string; eventId: string }
  | { kind: "relink"; claimId: string; otherId: string; relation: RelinkKind }
  | { kind: "retype"; entityId: string; after: EntityType }
  // An entity's line set by the owner (9 Dec): the entity editor leaves it alone until it is undone.
  | { kind: "describe"; entityId: string; line: string }
  // A sentence of the story's current edition rewritten, or dropped when `text` is null; `seen`
  // is its plain text as the owner saw it, so a place that moved since is refused.
  | {
      kind: "prose";
      storyId: string;
      at: SentencePlace;
      seen: string;
      text: string | null;
    }
  | {
      kind: "attribution";
      assertionId: string;
      actorEntityId: string | null;
      actorLabel: string;
    }
  | { kind: "rejudge"; claimId: string; label: TrustLabel };

export interface OwnerFixRequest {
  key: string;
  // The owner's user ID.
  author: string;
  fix: OwnerFix;
  // The owner's why, kept on the correction row.
  reason: string;
}

export type OwnerFixOutcome =
  | { receipt: DecisionReceipt }
  | { invalid: string[] };

const fixKey = (key: string) => `fix:${key}`;

const run = (db: Database, query: ReturnType<typeof sql>) =>
  db.run(query) as Statement;

interface Written {
  statements: Statement[];
  touched: Partial<Record<SubjectKind, string[]>>;
  subject: { kind: SubjectKind; id: string };
  // What an undo restores; absent for an edit that cannot be undone.
  payload: unknown;
}

type Plan = Written | { invalid: string[] };

const fromApproval = (
  approved: Approval,
  subject: Written["subject"],
  payload: unknown
): Plan =>
  "invalid" in approved
    ? approved
    : {
        statements: approved.statements,
        touched: approved.touched,
        subject,
        payload,
      };

const retype = async (
  db: Database,
  fix: Extract<OwnerFix, { kind: "retype" }>
): Promise<Plan> => {
  const row = await db.get<{ type: string; merged: string | null }>(sql`
    select type, merged_into as merged from entity where id = ${fix.entityId}`);
  if (!row || row.merged !== null) {
    return { invalid: [`entity ${fix.entityId} is gone`] };
  }
  if (row.type === fix.after) {
    return { invalid: [`entity ${fix.entityId} is already a ${fix.after}`] };
  }
  const edit: AppliedAuditEdit = {
    fix: "retype",
    entityId: fix.entityId,
    before: row.type,
    after: fix.after,
  };
  return {
    statements: [
      run(
        db,
        sql`update entity set type = ${fix.after} where id = ${fix.entityId}`
      ),
    ],
    touched: { entity: [fix.entityId] },
    subject: { kind: "entity", id: fix.entityId },
    payload: edit,
  };
};

const describe = async (
  db: Database,
  fix: Extract<OwnerFix, { kind: "describe" }>
): Promise<Plan> => {
  const line = fix.line.trim().replaceAll(/\s+/gu, " ").replace(/\.$/u, "");
  if (line.length === 0 || line.length > DESCRIPTION_MAX_CHARS) {
    return {
      invalid: [
        `an entity's line runs 1 to ${DESCRIPTION_MAX_CHARS} characters, without a full stop`,
      ],
    };
  }
  const row = await db.get<{
    description: string | null;
    merged: string | null;
  }>(sql`
    select description, merged_into as merged from entity where id = ${fix.entityId}`);
  if (!row || row.merged !== null) {
    return { invalid: [`entity ${fix.entityId} is gone`] };
  }
  if (row.description === line) {
    return { invalid: [`entity ${fix.entityId} already reads "${line}"`] };
  }
  const edit: AppliedAuditEdit = {
    fix: "describe",
    entityId: fix.entityId,
    before: row.description,
    after: line,
  };
  return {
    statements: [
      run(
        db,
        sql`update entity set description = ${line} where id = ${fix.entityId}`
      ),
    ],
    touched: { entity: [fix.entityId] },
    subject: { kind: "entity", id: fix.entityId },
    payload: edit,
  };
};

const LINK = /\[(?<label>[^\]]+)\]\([^)]+\)/gu;
const SPACE = /\s+/gu;

const wordsOf = (text: string) =>
  text.replaceAll(LINK, "$<label>").replaceAll(SPACE, " ").trim();

/** A sentence's words without its entity links, for comparing what the owner saw. */
const sameWords = (text: string, seen: string) =>
  wordsOf(text) === wordsOf(seen);

const sentenceAt = (
  edition: NonNullable<Awaited<ReturnType<typeof currentEdition>>>["edition"],
  at: SentencePlace
): EditionSentence | null => {
  if (at.list === "standfirst") {
    return edition.standfirst[at.index] ?? null;
  }
  const block = edition.blocks[at.block];
  return block?.kind === "facts" || block?.kind === "analysis"
    ? (block.sentences[at.index] ?? null)
    : null;
};

const prose = async (
  db: Database,
  fix: Extract<OwnerFix, { kind: "prose" }>,
  reason: string,
  now: number
): Promise<Plan> => {
  const current = await currentEdition(db, fix.storyId);
  const before = current ? sentenceAt(current.edition, fix.at) : null;
  if (!(current && before && sameWords(before.text, fix.seen))) {
    return {
      invalid: [
        "that sentence is no longer where it was in the story's edition; reload the page",
      ],
    };
  }
  if (fix.text !== null && fix.text.trim() === before.text) {
    return { invalid: ["the new sentence is the same as the old"] };
  }
  const after: EditionSentence[] =
    fix.text === null ? [] : [{ ...before, text: fix.text.trim() }];
  const resolved: Extract<ResolvedFix, { kind: "prose" }> = {
    kind: "prose",
    at: fix.at,
    before,
    after,
  };
  const patch = patched(
    current.edition,
    [{ fix: resolved, note: reason }],
    now
  );
  // Readers see the correction in the feed, by the reason shown beside the sentence.
  const line = correctionLine(db, {
    storyId: fix.storyId,
    headline: reasonOf(reason),
    claimIds: [...new Set(before.cites)],
  });
  const edit: AppliedAuditEdit = {
    fix: "prose",
    storyId: fix.storyId,
    revision: current.revision,
    at: fix.at,
    before,
    after: after.map((s) => ({
      ...s,
      check: {
        status: "corrected",
        reason: reasonOf(reason),
        before: before.text,
        at: now,
      },
    })),
    feedEntryId: line.id,
  };
  return {
    statements: [
      run(
        db,
        sql`update edition set body = ${JSON.stringify(patch.edition)}
          where subject_kind = 'story' and subject_id = ${fix.storyId}
            and revision = ${current.revision}`
      ),
      line.statement,
    ],
    touched: { story: [fix.storyId] },
    subject: { kind: "story", id: fix.storyId },
    payload: edit,
  };
};

const attribution = async (
  db: Database,
  fix: Extract<OwnerFix, { kind: "attribution" }>
): Promise<Plan> => {
  const row = await db.get<{
    actorEntityId: string | null;
    actorLabel: string;
    claimId: string;
    visibility: string;
  }>(sql`
    select actor_entity_id as actorEntityId, actor_label as actorLabel,
      claim_id as claimId, visibility from assertion where id = ${fix.assertionId}`);
  if (!row || row.visibility === "deleted") {
    return { invalid: [`assertion ${fix.assertionId} is gone`] };
  }
  if (fix.actorEntityId) {
    const speaker = await live(db, "entity", fix.actorEntityId);
    if (!speaker) {
      return { invalid: [`entity ${fix.actorEntityId} is gone`] };
    }
  }
  const story = await storyOf(db, "assertion", fix.assertionId);
  const edit: AppliedAuditEdit = {
    fix: "attribution",
    assertionId: fix.assertionId,
    before: { actorEntityId: row.actorEntityId, actorLabel: row.actorLabel },
    after: { actorEntityId: fix.actorEntityId, actorLabel: fix.actorLabel },
  };
  return {
    statements: [
      run(
        db,
        sql`update assertion set actor_entity_id = ${fix.actorEntityId},
          actor_label = ${fix.actorLabel} where id = ${fix.assertionId}`
      ),
    ],
    // The speaker is evidence: the claim is judged again with it.
    touched: {
      assertion: [fix.assertionId],
      claim: [row.claimId],
      ...(story ? { story: [story] } : {}),
    },
    subject: { kind: "assertion", id: fix.assertionId },
    payload: edit,
  };
};

/**
 * The owner's trust label, as an assessment of its own. It carries the claim's current evidence
 * key, so editors keep it until new reporting changes the claim.
 */
const rejudge = async (
  db: Database,
  fix: Extract<OwnerFix, { kind: "rejudge" }>,
  reason: string,
  now: Date
): Promise<Plan> => {
  const row = await db.get<{
    label: string | null;
    judgedKey: string | null;
  }>(sql`
    select label, judged_key as judgedKey from claim
    where id = ${fix.claimId} and merged_into is null and visibility != 'deleted'`);
  const story = row ? await storyOf(db, "claim", fix.claimId) : null;
  const view = story ? await loadStoryView(db, story) : null;
  const claim = view?.claims.find((c) => c.id === fix.claimId);
  if (!(row && story && view && claim)) {
    return { invalid: [`claim ${fix.claimId} is gone`] };
  }
  const key = evidenceKey(
    claim,
    evidenceByClaim(view).get(claim.id) ?? [],
    claim.rivals
  );
  const assessmentId = newId("asm");
  const edit: AppliedAuditEdit = {
    fix: "rejudge",
    claimId: fix.claimId,
    assessmentId,
    before: { label: row.label, judgedKey: row.judgedKey },
    after: fix.label,
  };
  return {
    statements: [
      run(
        db,
        sql`insert into assessment (id, claim_id, dimensions, incentives, rationale, label,
          rules_version, evidence_key, session_id)
          values (${assessmentId}, ${fix.claimId}, ${JSON.stringify({ owner: true })}, '[]',
            ${reason}, ${fix.label}, 'owner', ${key}, null)`
      ),
      run(
        db,
        sql`update claim set label = ${fix.label}, judged_key = ${key},
          label_changed_at = ${now.getTime()} where id = ${fix.claimId}`
      ),
    ],
    touched: { claim: [fix.claimId], story: [story] },
    subject: { kind: "claim", id: fix.claimId },
    payload: edit,
  };
};

/** The statements of one fix, what they touch, and what an undo needs. */
const planOf = async (
  db: Database,
  request: OwnerFixRequest,
  now: Date
): Promise<Plan> => {
  const { fix, reason } = request;
  switch (fix.kind) {
    case "merge": {
      return fromApproval(
        await approval(db, fix, now),
        { kind: fix.record, id: fix.fromId },
        { fix }
      );
    }
    case "move": {
      return fromApproval(
        await approval(db, fix, now),
        { kind: "claim", id: fix.claimId },
        { fix }
      );
    }
    case "relink": {
      // A same-as relink merges two claims, which cannot be undone; the others can.
      const payload: unknown =
        fix.relation === "same_as"
          ? { fix }
          : ({
              fix: "relink",
              claimId: fix.claimId,
              otherId: fix.otherId,
              relation: fix.relation,
            } satisfies AppliedAuditEdit);
      return fromApproval(
        await approval(db, fix, now),
        { kind: "claim", id: fix.claimId },
        payload
      );
    }
    case "retype": {
      return retype(db, fix);
    }
    case "describe": {
      return describe(db, fix);
    }
    case "prose": {
      return prose(db, fix, reason, now.getTime());
    }
    case "attribution": {
      return attribution(db, fix);
    }
    case "rejudge": {
      return rejudge(db, fix, reason, now);
    }
    default: {
      return { invalid: ["unknown fix"] };
    }
  }
};

const replayed = async (
  db: Database,
  key: string
): Promise<DecisionReceipt | null> => {
  const [row] = await db
    .select({ seq: change.seq, touched: change.touched })
    .from(change)
    .where(eq(change.key, fixKey(key)))
    .limit(1);
  return row ? { seq: row.seq, touched: row.touched, replayed: true } : null;
};

export const ownerFix = async (
  db: Database,
  request: OwnerFixRequest,
  now = new Date()
): Promise<OwnerFixOutcome> => {
  const first = await replayed(db, request.key);
  if (first) {
    return { receipt: first };
  }
  const plan = await planOf(db, request, now);
  if ("invalid" in plan) {
    return plan;
  }
  const correctionId = newId("cor");
  await runBatch(db, [
    ...plan.statements,
    db.insert(correction).values({
      id: correctionId,
      subjectKind: plan.subject.kind,
      subjectId: plan.subject.id,
      action: "audit_edit",
      payload: plan.payload,
      status: "applied",
      author: request.author,
      reason: request.reason,
      decidedAt: now,
    }) as Statement,
    db.insert(change).values({
      kind: "owner_fix",
      actor: request.author,
      key: fixKey(request.key),
      touched: plan.touched,
      receipt: { ids: { correction: correctionId }, impact: {} },
    }) as Statement,
  ]);
  const done = await replayed(db, request.key);
  if (!done) {
    throw new Error("the fix was written but its change row is missing");
  }
  return { receipt: { ...done, replayed: false } };
};

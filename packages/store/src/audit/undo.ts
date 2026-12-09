import type { Database } from "@world-ledger/db";
import type { Edition } from "@world-ledger/domain/contracts/story";
import { sql } from "drizzle-orm";

import { withdrawLine } from "../correction-lines";
import { regroupStatements } from "../editing/edit";
import type { Statement } from "../statements";
import type { AppliedAuditEdit } from "./apply";

// Undoing an auditor's applied edit (the owner's undo, through `correct`): each kind restores what
// its correction row says it changed, or says why it no longer can.

const sentencesAt = (
  edition: Edition,
  edit: Extract<AppliedAuditEdit, { fix: "prose" }>
) => {
  if (edit.at.list === "standfirst") {
    return edition.standfirst;
  }
  const block = edition.blocks[edit.at.block];
  return block?.kind === "facts" || block?.kind === "analysis"
    ? block.sentences
    : null;
};

const undoProse = async (
  db: Database,
  edit: Extract<AppliedAuditEdit, { fix: "prose" }>
): Promise<{ statements: Statement[] } | { invalid: string[] }> => {
  const [row] = await db.all<{ body: string }>(sql`
    select body from edition where subject_kind = 'story'
      and subject_id = ${edit.storyId} and revision = ${edit.revision}`);
  const edition = row ? (JSON.parse(row.body) as Edition) : null;
  const list = edition ? sentencesAt(edition, edit) : null;
  const now = list?.slice(edit.at.index, edit.at.index + edit.after.length);
  const unchanged =
    now?.length === edit.after.length &&
    now.every((s, i) => s.text === edit.after[i]?.text);
  if (!(edition && list && unchanged)) {
    return {
      invalid: [
        "the edition changed since the audit's edit, so it cannot be undone exactly",
      ],
    };
  }
  list.splice(edit.at.index, edit.after.length, edit.before);
  return {
    statements: [
      db.run(sql`update edition set body = ${JSON.stringify(edition)}
        where subject_kind = 'story' and subject_id = ${edit.storyId}
          and revision = ${edit.revision}`) as Statement,
      // The correction never stood, so its feed line goes too.
      ...(edit.feedEntryId ? [withdrawLine(db, edit.feedEntryId)] : []),
    ],
  };
};

/** An event moved back to the story it left; a story opened only for it is hidden again. */
const undoRegroup = (
  db: Database,
  edit: Extract<AppliedAuditEdit, { fix: "regroup" }>
): { statements: Statement[]; stories: string[] } => ({
  statements: [
    ...regroupStatements(db, {
      eventId: edit.eventId,
      fromStoryId: edit.toStoryId,
      toStoryId: edit.fromStoryId,
    }),
    ...(edit.newStory
      ? [
          db.run(sql`update story set visibility = 'hidden'
            where id = ${edit.toStoryId} and not exists (select 1 from event
              where story_id = ${edit.toStoryId} and merged_into is null)`) as Statement,
        ]
      : []),
  ],
  stories: [edit.fromStoryId, edit.toStoryId],
});

/** A merged story stands again, with the events it brought; its topics return on its next edit. */
const undoStoryMerge = (
  db: Database,
  edit: Extract<AppliedAuditEdit, { fix: "story_merge" }>
): { statements: Statement[]; stories: string[] } => ({
  statements: [
    db.run(sql`update story set merged_into = null
      where id = ${edit.fromStoryId} and merged_into = ${edit.intoStoryId}`) as Statement,
    ...edit.eventIds.flatMap((eventId) =>
      regroupStatements(db, {
        eventId,
        fromStoryId: edit.intoStoryId,
        toStoryId: edit.fromStoryId,
      })
    ),
  ],
  stories: [edit.fromStoryId, edit.intoStoryId],
});

export const undoAuditEdit = async (
  db: Database,
  payload: unknown
): Promise<
  { statements: Statement[]; stories?: string[] } | { invalid: string[] }
> => {
  const edit = payload as AppliedAuditEdit | null;
  switch (edit?.fix) {
    case "prose": {
      return await undoProse(db, edit);
    }
    case "retype": {
      return {
        statements: [
          db.run(sql`update entity set type = ${edit.before}
            where id = ${edit.entityId}`) as Statement,
        ],
      };
    }
    case "describe": {
      return {
        statements: [
          db.run(sql`update entity set description = ${edit.before}
            where id = ${edit.entityId}`) as Statement,
        ],
      };
    }
    case "relink": {
      return {
        statements: [
          db.run(sql`delete from claim_relation where claim_id = ${edit.claimId}
            and other_claim_id = ${edit.otherId} and kind = ${edit.relation}`) as Statement,
        ],
      };
    }
    case "attribution": {
      return {
        statements: [
          db.run(sql`update assertion set actor_entity_id = ${edit.before.actorEntityId},
            actor_label = ${edit.before.actorLabel} where id = ${edit.assertionId}`) as Statement,
        ],
      };
    }
    case "regroup": {
      return undoRegroup(db, edit);
    }
    case "story_merge": {
      return undoStoryMerge(db, edit);
    }
    case "rejudge": {
      return {
        statements: [
          db.run(
            sql`delete from assessment where id = ${edit.assessmentId}`
          ) as Statement,
          db.run(sql`update claim set label = ${edit.before.label},
            judged_key = ${edit.before.judgedKey} where id = ${edit.claimId}`) as Statement,
        ],
      };
    }
    default: {
      return { invalid: ["this correction holds no edit to undo"] };
    }
  }
};

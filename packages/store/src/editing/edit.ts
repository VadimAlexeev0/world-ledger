import type { Database } from "@world-ledger/db";
import {
  assessment,
  change,
  claim,
  claimRelation,
  correction,
  edition,
  event,
  marker,
  relation,
  story,
  storyLink,
  storyTopic,
  topic,
} from "@world-ledger/db/schema/ledger";
import { newId } from "@world-ledger/domain/ids";
import { slugify } from "@world-ledger/domain/keys";
import type { TrustLabel } from "@world-ledger/domain/vocabulary";
import { and, eq, sql } from "drizzle-orm";

import { liveIds } from "../live";
import type { MergeableKind } from "../live";
import { inList, insertRows, runBatch } from "../statements";
import type { Statement } from "../statements";
import { renameTopic } from "../topic-names";
import { planEdit } from "./plan";
import type { EditPlan, EditState } from "./plan";
import { editKey } from "./types";
import type { EditOutcome, EditReceipt, StoryEdit } from "./types";

// The runner: an editor's result becomes one D1 batch, which is one transaction, ending in its change
// row (architecture.md §4). Editing the same story at the same revision again returns the first
// receipt and writes nothing.

const run = (db: Database, query: ReturnType<typeof sql>): Statement =>
  db.run(query) as unknown as Statement;

/** The receipt of an edit already written, if there is one. */
export const editedReceipt = async (
  db: Database,
  storyId: string,
  revision: number
): Promise<EditReceipt | null> => {
  const [row] = await db
    .select({ seq: change.seq, touched: change.touched })
    .from(change)
    .where(eq(change.key, editKey(storyId, revision)))
    .limit(1);
  return row
    ? {
        seq: row.seq,
        revision,
        touched: row.touched,
        replayed: true,
        notes: [],
      }
    : null;
};

const referenced = (edit: StoryEdit): Record<MergeableKind, string[]> => ({
  claim: [
    ...edit.assessments.map((a) => a.claimId),
    ...edit.relinks.flatMap((r) => [r.claimId, r.otherId]),
    ...edit.moves.map((m) => m.claimId),
  ],
  event: [
    ...edit.merges.flatMap((m) =>
      m.kind === "event" ? [m.fromId, m.intoId] : []
    ),
    ...edit.moves.map((m) => m.eventId),
    ...Object.keys(edit.write.edition.eventHeadlines),
    ...(edit.regroups ?? []).map((r) => r.eventId),
  ],
  story: [
    edit.storyId,
    ...edit.merges.filter((m) => m.kind === "story").map((m) => m.fromId),
    ...edit.write.storyLinks.map((l) => l.toStoryId),
    ...(edit.regroups ?? []).flatMap((r) => (r.storyId ? [r.storyId] : [])),
  ],
  entity: [],
  relation: [],
});

/** What the planner needs to know about the ledger as it is now. */
const loadState = async (db: Database, edit: StoryEdit): Promise<EditState> => {
  const refs = referenced(edit);
  const live = new Map<string, string | null>();
  for (const kind of ["claim", "event", "story"] as const) {
    // oxlint-disable-next-line no-await-in-loop -- three small lookups, one per kind
    for (const [id, to] of await liveIds(db, kind, [...new Set(refs[kind])])) {
      live.set(id, to);
    }
  }
  const slugs = edit.write.topics.flatMap((t) => ("slug" in t ? [t.slug] : []));
  const [current, labels, topics] = await Promise.all([
    db.all<{ revision: number; visibility: string }>(sql`
      select revision, visibility from story where id = ${edit.storyId}`),
    db.all<{ id: string; label: TrustLabel | null }>(sql`
      select id, label from claim where id in ${inList(edit.assessments.map((a) => a.claimId))}`),
    db.all<{ id: string; slug: string }>(sql`
      select id, slug from topic where slug in ${inList(slugs)}`),
  ]);
  const topicIds = [
    ...edit.write.topicSummaries.flatMap((s) =>
      "id" in s.topic ? [s.topic.id] : []
    ),
    ...topics.map((t) => t.id),
  ];
  const revisions = await db.all<{ id: string; revision: number }>(sql`
    select subject_id as id, max(revision) as revision from edition
    where subject_kind = 'topic' and subject_id in ${inList(topicIds)}
    group by subject_id`);
  const merged = edit.merges
    .filter((m) => m.kind === "story")
    .map((m) => m.fromId);
  const mergedEvents = await db.all<{ id: string; story: string }>(sql`
    select id, story_id as story from event
    where story_id in ${inList(merged)} and merged_into is null`);
  const storyEvents = new Map<string, string[]>();
  for (const e of mergedEvents) {
    storyEvents.set(e.story, [...(storyEvents.get(e.story) ?? []), e.id]);
  }
  const [row] = current;
  return {
    storyEvents,
    revision:
      row &&
      row.visibility !== "deleted" &&
      live.get(edit.storyId) === edit.storyId
        ? row.revision
        : null,
    live,
    labels: new Map(labels.map((l) => [l.id, l.label])),
    topics: new Map(topics.map((t) => [t.slug, t.id])),
    topicRevisions: new Map(revisions.map((r) => [r.id, r.revision])),
  };
};

/** A claim merged into another: its assertions, links and backing move to it. */
export const sameAsStatements = (
  db: Database,
  { claimId, otherId }: EditPlan["sameAs"][number]
): Statement[] => [
  run(
    db,
    sql`update or ignore assertion set claim_id = ${otherId} where claim_id = ${claimId}`
  ),
  run(
    db,
    sql`insert or ignore into claim_relation (claim_id, other_claim_id, kind)
      select ${otherId}, other_claim_id, kind from claim_relation
      where claim_id = ${claimId} and other_claim_id != ${otherId}`
  ),
  run(
    db,
    sql`insert or ignore into claim_relation (claim_id, other_claim_id, kind)
      select claim_id, ${otherId}, kind from claim_relation
      where other_claim_id = ${claimId} and claim_id != ${otherId}`
  ),
  run(
    db,
    sql`delete from claim_relation where claim_id = ${claimId} or other_claim_id = ${claimId}`
  ),
  run(
    db,
    sql`insert or ignore into relation_claim (relation_id, claim_id, stance)
      select relation_id, ${otherId}, stance from relation_claim where claim_id = ${claimId}`
  ),
  run(db, sql`delete from relation_claim where claim_id = ${claimId}`),
  db
    .update(claim)
    .set({ mergedInto: otherId })
    .where(eq(claim.id, claimId)) as Statement,
  run(db, sql`delete from search where kind = 'claim' and id = ${claimId}`),
];

/** A story merged into the one edited: its events and feed move to it. */
export const storyMergeStatements = (
  db: Database,
  fromId: string,
  intoId: string
): Statement[] => [
  run(
    db,
    sql`update event set story_id = ${intoId} where story_id = ${fromId}`
  ),
  run(
    db,
    sql`update feed_entry set story_id = ${intoId} where story_id = ${fromId}`
  ),
  run(db, sql`delete from story_topic where story_id = ${fromId}`),
  db
    .update(story)
    .set({ mergedInto: intoId })
    .where(eq(story.id, fromId)) as Statement,
  run(db, sql`delete from search where kind = 'story' and id = ${fromId}`),
];

/**
 * An event moved to another story, with its lines in the feed (owner, 9 Dec 2026: the editor
 * reorganises stories). Only from the story named, so a replay or an undo never moves it twice.
 */
export const regroupStatements = (
  db: Database,
  {
    eventId,
    fromStoryId,
    toStoryId,
  }: { eventId: string; fromStoryId: string; toStoryId: string }
): Statement[] => [
  run(
    db,
    sql`update event set story_id = ${toStoryId}
      where id = ${eventId} and story_id = ${fromStoryId}`
  ),
  run(
    db,
    sql`update feed_entry set story_id = ${toStoryId}
      where event_id = ${eventId} and story_id = ${fromStoryId}`
  ),
];

/** An event merged into another: its claims, participants and feed move to it. */
export const eventMergeStatements = (
  db: Database,
  { fromId, intoId }: EditPlan["eventMerges"][number]
): Statement[] => [
  run(
    db,
    sql`update claim set event_id = ${intoId} where event_id = ${fromId}`
  ),
  run(
    db,
    sql`insert or ignore into event_entity (event_id, entity_id, role)
      select ${intoId}, entity_id, role from event_entity where event_id = ${fromId}`
  ),
  run(
    db,
    sql`update feed_entry set event_id = ${intoId},
      story_id = (select story_id from event where id = ${intoId}) where event_id = ${fromId}`
  ),
  db
    .update(event)
    .set({ mergedInto: intoId })
    .where(eq(event.id, fromId)) as Statement,
  run(db, sql`delete from search where kind = 'event' and id = ${fromId}`),
];

/** Every write of a planned edit, in an order its foreign keys allow. */
export const editStatements = (
  db: Database,
  edit: StoryEdit,
  plan: EditPlan,
  now: Date
): Statement[] => [
  ...insertRows(db, assessment, plan.assessments),
  ...plan.claimLabels.map(
    (c) =>
      db
        .update(claim)
        .set({
          label: c.label,
          judgedKey: c.judgedKey,
          ...(c.changed ? { labelChangedAt: now } : {}),
        })
        .where(eq(claim.id, c.id)) as Statement
  ),
  ...plan.relationLabels.map(
    (r) =>
      db
        .update(relation)
        .set({ label: r.label })
        .where(eq(relation.id, r.id)) as Statement
  ),
  ...insertRows(db, claimRelation, plan.rivals, { ignore: true }),
  ...plan.sameAs.flatMap((s) => sameAsStatements(db, s)),
  ...plan.storyMerges.flatMap((id) =>
    storyMergeStatements(db, id, edit.storyId)
  ),
  ...plan.moves.map(
    (m) =>
      db
        .update(claim)
        .set({ eventId: m.eventId })
        .where(eq(claim.id, m.claimId)) as Statement
  ),
  ...plan.eventMerges.flatMap((m) => eventMergeStatements(db, m)),
  ...insertRows(db, story, plan.newStories),
  ...plan.regroups.flatMap((r) => regroupStatements(db, r)),
  ...insertRows(
    db,
    correction,
    plan.corrections.map((c) => ({ ...c, decidedAt: now }))
  ),
  ...insertRows(db, topic, plan.topics, { ignore: true }),
  db
    .delete(storyTopic)
    .where(eq(storyTopic.storyId, edit.storyId)) as Statement,
  ...insertRows(db, storyTopic, plan.storyTopics, { ignore: true }),
  db
    .delete(storyLink)
    .where(eq(storyLink.fromStoryId, edit.storyId)) as Statement,
  ...insertRows(db, storyLink, plan.storyLinks, { ignore: true }),
  ...insertRows(db, edition, plan.editions),
  db
    .update(story)
    .set({
      title: plan.story.title,
      status: plan.story.status,
      significance: plan.story.significance,
      revision: plan.story.revision,
    })
    .where(
      and(
        eq(story.id, edit.storyId),
        sql`${story.revision} < ${plan.story.revision}`
      )
    ) as Statement,
  ...plan.headlines.map(
    (h) =>
      db
        .update(event)
        .set({ headline: h.headline })
        .where(eq(event.id, h.eventId)) as Statement
  ),
  ...insertRows(db, marker, plan.markers),
  ...plan.search.flatMap((r) => [
    run(db, sql`delete from search where kind = ${r.kind} and id = ${r.id}`),
    run(
      db,
      sql`insert into search (kind, id, text) values (${r.kind}, ${r.id}, ${r.text})`
    ),
  ]),
  db.insert(change).values({
    kind: "edit",
    actor: edit.sessionId,
    key: editKey(edit.storyId, edit.revision),
    touched: plan.touched,
    receipt: { ids: {}, impact: {} },
  }) as Statement,
];

/**
 * The editor's topic renames, each a correction the console lists and the owner can undo. A name
 * another topic has (in the ledger, or new in this edition, or renamed to just before) is left
 * out with a note: the edition stands.
 */
export const renameStatements = async (
  db: Database,
  renames: StoryEdit["write"]["topicRenames"],
  sessionId: string,
  newSlugs: readonly string[] = []
): Promise<{ statements: Statement[]; notes: string[] }> => {
  const statements: Statement[] = [];
  const notes: string[] = [];
  const claimed = new Set(newSlugs);
  for (const r of renames) {
    if (claimed.has(slugify(r.name))) {
      notes.push(`topic rename left out: another topic is named "${r.name}"`);
      continue;
    }
    // oxlint-disable-next-line no-await-in-loop -- an edition renames a topic or two at most
    const renamed = await renameTopic(db, r.id, r.name);
    if ("invalid" in renamed) {
      notes.push(`topic rename left out: ${renamed.invalid.join("; ")}`);
      continue;
    }
    claimed.add(slugify(r.name));
    statements.push(
      ...renamed.statements,
      db.insert(correction).values({
        id: newId("cor"),
        subjectKind: "topic",
        subjectId: r.id,
        action: "rename",
        payload: renamed.payload,
        status: "applied",
        author: sessionId,
        reason: r.why,
        decidedAt: new Date(),
      }) as Statement
    );
  }
  return { statements, notes };
};

/**
 * Writes a story editor's result: idempotent by story and revision, checked against the ledger as
 * it is, and written as one batch. Called by the Ledger writer, and by local trials.
 */
export const editStory = async (
  db: Database,
  edit: StoryEdit,
  now: Date = new Date()
): Promise<EditOutcome> => {
  const first = await editedReceipt(db, edit.storyId, edit.revision);
  if (first) {
    return { receipt: first };
  }
  const planned = planEdit(edit, await loadState(db, edit));
  if (!planned.ok) {
    return { invalid: planned.errors };
  }
  const renames = await renameStatements(
    db,
    edit.write.topicRenames,
    edit.sessionId,
    edit.write.topics.flatMap((t) => ("slug" in t ? [t.slug] : []))
  );
  await runBatch(db, [
    ...editStatements(db, edit, planned.plan, now),
    ...renames.statements,
  ]);
  const written = await editedReceipt(db, edit.storyId, edit.revision);
  if (!written) {
    throw new Error(`the edit of ${edit.storyId} wrote no change row`);
  }
  return {
    receipt: {
      ...written,
      replayed: false,
      notes: [...planned.plan.notes, ...renames.notes],
    },
  };
};

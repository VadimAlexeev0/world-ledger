import type { Database } from "@world-ledger/db";
import { timePrecisions, visibilities } from "@world-ledger/domain/vocabulary";
import { sql } from "drizzle-orm";
import { z } from "zod";

// What the owner's page keeps that readers no longer see (design.md §8): the page's own record when
// it is hidden or deleted, and the events, claims and relations on it that are, each to stand
// dimmed in its place with an undo. Readers' views never carry them; this is the owner's alone.

const outOfView = z.enum(visibilities).exclude(["visible"]);

export const hiddenOnPageSchema = z.object({
  // The page's own record, when it is out of readers' view.
  self: outOfView.nullable(),
  events: z.array(
    z.object({
      id: z.string(),
      headline: z.string(),
      when: z.object({ at: z.number(), precision: z.enum(timePrecisions) }),
      place: z.string().nullable(),
      scheduled: z.boolean(),
      background: z.boolean(),
      visibility: outOfView,
    })
  ),
  // Claims hidden from events readers still see.
  claims: z.array(
    z.object({
      id: z.string(),
      eventId: z.string(),
      proposition: z.string(),
      visibility: outOfView,
    })
  ),
  relations: z.array(
    z.object({
      id: z.string(),
      subject: z.object({ id: z.string(), name: z.string() }),
      type: z.string(),
      object: z.object({ id: z.string(), name: z.string() }),
      visibility: outOfView,
    })
  ),
});
export type HiddenOnPage = z.infer<typeof hiddenOnPageSchema>;

const selfRow = z.array(z.object({ visibility: z.enum(visibilities) }));
const eventRows = z.array(
  z.object({
    id: z.string(),
    headline: z.string(),
    at: z.number(),
    precision: z.enum(timePrecisions),
    place: z.string().nullable(),
    scheduled: z.number(),
    background: z.number(),
    visibility: outOfView,
  })
);
const claimRows = hiddenOnPageSchema.shape.claims;
const relationRows = z.array(
  z.object({
    id: z.string(),
    subjectId: z.string(),
    subjectName: z.string(),
    type: z.string(),
    objectId: z.string(),
    objectName: z.string(),
    visibility: outOfView,
  })
);

const selfOf = (rows: unknown): HiddenOnPage["self"] => {
  const [row] = selfRow.parse(rows);
  return row && row.visibility !== "visible" ? row.visibility : null;
};

/** A story's hidden events and claims, and the story itself when it is hidden. */
const onStory = async (db: Database, id: string): Promise<HiddenOnPage> => {
  const [self, events, claims] = await Promise.all([
    db.all(sql`select visibility from story where id = ${id}`),
    db.all(sql`
      select id, headline, time_start as at, time_precision as precision,
        place_label as place, scheduled, background, visibility
      from event
      where story_id = ${id} and visibility <> 'visible' and merged_into is null
      order by time_start desc`),
    db.all(sql`
      select c.id, c.event_id as eventId, c.proposition, c.visibility
      from claim c join event e on e.id = c.event_id
      where e.story_id = ${id} and e.visibility = 'visible' and e.merged_into is null
        and c.visibility <> 'visible' and c.merged_into is null
      order by c.id`),
  ]);
  return {
    self: selfOf(self),
    events: eventRows.parse(events).map((e) => ({
      id: e.id,
      headline: e.headline,
      when: { at: e.at, precision: e.precision },
      place: e.place,
      scheduled: e.scheduled === 1,
      background: e.background === 1,
      visibility: e.visibility,
    })),
    claims: claimRows.parse(claims),
    relations: [],
  };
};

/** An entity's hidden relations, and the entity itself when it is hidden. */
const onEntity = async (db: Database, id: string): Promise<HiddenOnPage> => {
  const [self, relations] = await Promise.all([
    db.all(sql`select visibility from entity where id = ${id}`),
    db.all(sql`
      select r.id, r.subject_id as subjectId, s.name as subjectName, r.type,
        r.object_id as objectId, o.name as objectName, r.visibility
      from relation r
      join entity s on s.id = r.subject_id
      join entity o on o.id = r.object_id
      where (r.subject_id = ${id} or r.object_id = ${id})
        and r.visibility <> 'visible' and r.merged_into is null
      order by r.id`),
  ]);
  return {
    self: selfOf(self),
    events: [],
    claims: [],
    relations: relationRows.parse(relations).map((r) => ({
      id: r.id,
      subject: { id: r.subjectId, name: r.subjectName },
      type: r.type,
      object: { id: r.objectId, name: r.objectName },
      visibility: r.visibility,
    })),
  };
};

/** What the owner's story or entity page keeps that readers no longer see. */
export const loadHiddenOnPage = (
  db: Database,
  page: { kind: "story" | "entity"; id: string }
): Promise<HiddenOnPage> =>
  page.kind === "story" ? onStory(db, page.id) : onEntity(db, page.id);

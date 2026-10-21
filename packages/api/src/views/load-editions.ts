import { edition, story } from "@world-ledger/db/schema/ledger";
import {
  blockSchema,
  entityEditionSchema,
  storyEditionSchema,
  topicEditionSchema,
} from "@world-ledger/reader/contract";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { fresh, inList, shown } from "./state";
import type { LoadKind, ViewState } from "./state";

// Editions are the editors' writing, stored as JSON. Each body is checked against the editors'
// contract as it is read: one that fails is left out (and logged) rather than drawn wrong. A story's
// block outside the contract is left out on its own, so one bad tile does not unwrite a story.

type Subject = "story" | "entity" | "topic";

const parsed = <S extends z.ZodType>(
  schema: S,
  subject: Subject,
  id: string,
  body: unknown
): z.infer<S> | null => {
  const result = schema.safeParse(body);
  if (!result.success) {
    console.error(
      `${subject} ${id}: edition does not match the contract`,
      result.error.issues
    );
    return null;
  }
  return result.data;
};

const latestRows = (
  state: ViewState,
  subject: Subject,
  kind: LoadKind,
  ids: Iterable<string>
) => {
  const list = fresh(state, kind, ids);
  if (list.length === 0) {
    return Promise.resolve([]);
  }
  return state.db
    .select()
    .from(edition)
    .where(
      and(
        eq(edition.subjectKind, subject),
        inArray(edition.subjectId, inList(list)),
        eq(
          edition.revision,
          sql`(select max(e.revision) from edition e where e.subject_kind = ${subject} and e.subject_id = ${edition.subjectId})`
        )
      )
    );
};

// A story edition with its blocks unchecked, so each can be checked apart.
const looseStoryEdition = storyEditionSchema.extend({
  blocks: z.array(z.unknown()),
});

/**
 * A story's edition as the reader can draw it: whole if it keeps to the contract, else without the
 * blocks that don't; null when what remains (title, standfirst, headlines) doesn't keep to it.
 */
export const storyEditionOf = (
  id: string,
  body: unknown
): z.infer<typeof storyEditionSchema> | null => {
  const whole = storyEditionSchema.safeParse(body);
  if (whole.success) {
    return whole.data;
  }
  const loose = parsed(looseStoryEdition, "story", id, body);
  if (!loose) {
    return null;
  }
  const blocks = loose.blocks.flatMap((block, i) => {
    const one = blockSchema.safeParse(block);
    if (!one.success) {
      console.error(
        `story ${id}: block ${i} does not match the contract and is left out`,
        one.error.issues
      );
    }
    return one.success ? [one.data] : [];
  });
  return { ...loose, blocks };
};

/** The current edition of each story: the one at the story's revision. */
export const loadStoryEditions = async (
  state: ViewState,
  ids: Iterable<string>
): Promise<void> => {
  const list = fresh(state, "editions", ids);
  if (list.length === 0) {
    return;
  }
  const rows = await state.db
    .select({ subjectId: edition.subjectId, body: edition.body })
    .from(edition)
    // Only a story a reader may see, or the owner opened: hidden, deleted and merged-away stories
    // draw nothing.
    .innerJoin(
      story,
      and(
        eq(story.id, edition.subjectId),
        eq(story.revision, edition.revision),
        shown(state, story.visibility, story.id),
        isNull(story.mergedInto)
      )
    )
    .where(
      and(
        eq(edition.subjectKind, "story"),
        inArray(edition.subjectId, inList(list))
      )
    );
  for (const row of rows) {
    const body = storyEditionOf(row.subjectId, row.body);
    if (body) {
      state.editorial.stories.push({ ...body, id: row.subjectId });
    }
  }
};

/** Entities' profiles: their latest editions. */
export const loadEntityEditions = async (
  state: ViewState,
  ids: Iterable<string>
): Promise<void> => {
  for (const row of await latestRows(state, "entity", "entityEditions", ids)) {
    const body = parsed(entityEditionSchema, "entity", row.subjectId, row.body);
    if (body) {
      state.editorial.entities.push({ ...body, id: row.subjectId });
    }
  }
};

/** Topics' arc summaries: their latest editions. */
export const loadTopicEditions = async (
  state: ViewState,
  ids: Iterable<string>
): Promise<void> => {
  for (const row of await latestRows(state, "topic", "topicEditions", ids)) {
    const body = parsed(topicEditionSchema, "topic", row.subjectId, row.body);
    if (body) {
      state.editorial.topics.push({ ...body, id: row.subjectId });
    }
  }
};

import { edition, story } from "@world-ledger/db/schema/ledger";
import {
  entityEditionSchema,
  storyEditionSchema,
  topicEditionSchema,
} from "@world-ledger/reader/contract";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";

import { fresh, inList } from "./state";
import type { LoadKind, ViewState } from "./state";

// Editions are the editors' writing, stored as JSON. Each body is checked against the editors'
// contract as it is read: one that fails is left out (and logged) rather than drawn wrong.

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
    .innerJoin(
      story,
      and(eq(story.id, edition.subjectId), eq(story.revision, edition.revision))
    )
    .where(
      and(
        eq(edition.subjectKind, "story"),
        inArray(edition.subjectId, inList(list))
      )
    );
  for (const row of rows) {
    const body = parsed(storyEditionSchema, "story", row.subjectId, row.body);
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

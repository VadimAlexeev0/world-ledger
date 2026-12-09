import { source } from "@world-ledger/db/schema/ingest";
import {
  story,
  storyLink,
  storyTopic,
  topic,
} from "@world-ledger/db/schema/ledger";
import { and, getColumns, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";

import { loadStoryEditions, loadTopicEditions } from "./load-editions";
import { sourceRecord, storyRecord, topicRecord } from "./rows";
import { addNew, fresh, inList, shown } from "./state";
import type { ViewState } from "./state";

const headlinesSchema = z.record(z.string(), z.string());

const headlinesOf = (json: string | null): Record<string, string> => {
  if (!json) {
    return {};
  }
  const parsed = headlinesSchema.safeParse(JSON.parse(json));
  return parsed.success ? parsed.data : {};
};

// The editor's title and event headlines, read out of the current edition without the rest. The
// story's columns are written out in full: in a select from one table drizzle drops the table name
// from a selected subquery's columns, and a bare "revision" is the edition's own, so every edition
// matched and the first one's title showed (9 Dec, a story titled "test" on Russia's page).
const fromEdition = (path: string) =>
  sql<
    string | null
  >`(select json_extract(e.body, ${path}) from edition e where e.subject_kind = 'story' and e.subject_id = "story"."id" and e.revision = "story"."revision")`;

/** Every source: a few hundred rows at most, and coverage names the blocs no one heard from. */
export const loadSources = async (state: ViewState): Promise<void> => {
  if (state.sourcesLoaded) {
    return;
  }
  state.sourcesLoaded = true;
  const rows = await state.db.select().from(source);
  state.records.sources.push(...rows.map(sourceRecord));
};

export const loadTopics = async (
  state: ViewState,
  ids: Iterable<string>,
  { editions = false } = {}
): Promise<void> => {
  const wanted = [...ids];
  if (editions) {
    await loadTopicEditions(state, wanted);
  }
  const list = fresh(state, "topics", wanted);
  if (list.length > 0) {
    const rows = await state.db
      .select()
      .from(topic)
      .where(inArray(topic.id, inList(list)));
    state.records.topics.push(...rows.map(topicRecord));
  }
};

/**
 * Stories with their topics and titles (the editor's title once there is an edition); with
 * `editions`, their current editions too, which is what drawing a card or a page needs.
 */
export const loadStories = async (
  state: ViewState,
  ids: Iterable<string>,
  { editions = false } = {}
): Promise<void> => {
  const wanted = [...ids];
  if (editions) {
    await loadStoryEditions(state, wanted);
  }
  const list = fresh(state, "stories", wanted);
  if (list.length === 0) {
    return;
  }
  const rows = await state.db
    .select({
      ...getColumns(story),
      editionTitle: fromEdition("$.title"),
      eventHeadlines: fromEdition("$.eventHeadlines"),
    })
    .from(story)
    .where(
      and(
        inArray(story.id, inList(list)),
        shown(state, story.visibility, story.id),
        isNull(story.mergedInto)
      )
    );
  const memberships = await state.db
    .select()
    .from(storyTopic)
    .where(inArray(storyTopic.storyId, inList(list)))
    // The order topics were filed in, main topic first: the table keeps no rank of its own.
    .orderBy(sql`rowid`);
  for (const row of rows) {
    const topicIds = memberships
      .filter((m) => m.storyId === row.id)
      .map((m) => m.topicId);
    state.records.stories.push(
      storyRecord(row, {
        title: row.editionTitle ?? row.title,
        topicIds,
        eventHeadlines: headlinesOf(row.eventHeadlines),
      })
    );
  }
  await loadTopics(
    state,
    memberships.map((m) => m.topicId)
  );
};

/** Links to and from some stories, with the stories at their other ends. */
export const loadStoryLinks = async (
  state: ViewState,
  storyIds: Iterable<string>
): Promise<void> => {
  const list = fresh(state, "linksOfStory", storyIds);
  if (list.length === 0) {
    return;
  }
  const rows = await state.db
    .select()
    .from(storyLink)
    .where(
      or(
        inArray(storyLink.fromStoryId, inList(list)),
        inArray(storyLink.toStoryId, inList(list))
      )
    );
  addNew(
    state.records.storyLinks,
    rows.map((r) => ({
      fromStoryId: r.fromStoryId,
      toStoryId: r.toStoryId,
      type: r.type,
    })),
    (l) => `${l.fromStoryId}>${l.toStoryId}>${l.type}`
  );
  await loadStories(
    state,
    rows.flatMap((r) => [r.fromStoryId, r.toStoryId])
  );
};

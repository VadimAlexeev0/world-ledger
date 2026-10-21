import type { Database } from "@world-ledger/db";
import {
  event,
  feedEntry,
  story,
  storyTopic,
} from "@world-ledger/db/schema/ledger";
import type { FeedCursor, FeedPage } from "@world-ledger/reader/views/story";
import { and, count, desc, eq, gt, inArray, isNull, lt, or } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { loadClaimsInFull, loadEvents } from "./load-claims";
import { loadSources, loadStories } from "./load-stories";
import { updateRecord } from "./rows";
import { readerOf, viewState } from "./state";

// The feed past what a page first showed (UI milestone 10): older pages on request, and how many
// updates have landed since a page was drawn, for its "new updates" pill.

/** Which part of the ledger a feed covers: all of it, one topic's stories, or one story. */
export interface FeedScope {
  topicId?: string;
  storyId?: string;
}

const scoped = (db: Database, scope: FeedScope): SQL | undefined => {
  if (scope.storyId) {
    return eq(feedEntry.storyId, scope.storyId);
  }
  return scope.topicId
    ? inArray(
        feedEntry.storyId,
        db
          .select({ id: storyTopic.storyId })
          .from(storyTopic)
          .where(eq(storyTopic.topicId, scope.topicId))
      )
    : undefined;
};

/** Older than the cursor, in the order pages run: newest first, then by ID among equal times. */
const olderThan = (cursor: FeedCursor): SQL | undefined => {
  const at = new Date(cursor.at);
  return or(
    lt(feedEntry.createdAt, at),
    and(eq(feedEntry.createdAt, at), lt(feedEntry.id, cursor.id))
  );
};

/** A page of the feed older than the cursor, newest first, with where the page after it starts. */
export const loadFeedPage = async (
  db: Database,
  before: FeedCursor,
  limit: number,
  scope: FeedScope = {},
  now = Date.now()
): Promise<FeedPage> => {
  const rows = await db
    .select()
    .from(feedEntry)
    .where(
      and(
        olderThan(before),
        eq(feedEntry.visibility, "visible"),
        scoped(db, scope)
      )
    )
    .orderBy(desc(feedEntry.createdAt), desc(feedEntry.id))
    // One more than asked says whether there is a page after this one.
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const state = viewState(db, now);
  state.records.updates.push(...page.map(updateRecord));
  await loadSources(state);
  await loadStories(state, new Set(page.map((r) => r.storyId)));
  await loadEvents(state, {
    ids: page.flatMap((r) => (r.eventId ? [r.eventId] : [])),
  });
  await loadClaimsInFull(state, { ids: page.flatMap((r) => r.claimIds) });
  const oldest = page.at(-1);
  return {
    groups: readerOf(state).feedPage(),
    next:
      rows.length > limit && oldest
        ? { at: oldest.createdAt.getTime(), id: oldest.id }
        : null,
  };
};

/**
 * How many updates in the scope have landed since a page was drawn: those the feed would show,
 * so not background, and only in stories a reader can open.
 */
export const countUpdatesSince = async (
  db: Database,
  since: number,
  scope: FeedScope = {}
): Promise<number> => {
  const [row] = await db
    .select({ n: count() })
    .from(feedEntry)
    .innerJoin(story, eq(story.id, feedEntry.storyId))
    .leftJoin(event, eq(event.id, feedEntry.eventId))
    .where(
      and(
        gt(feedEntry.createdAt, new Date(since)),
        eq(feedEntry.visibility, "visible"),
        eq(story.visibility, "visible"),
        isNull(story.mergedInto),
        or(isNull(feedEntry.eventId), eq(event.background, false)),
        scoped(db, scope)
      )
    );
  return row?.n ?? 0;
};

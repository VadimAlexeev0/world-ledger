import type { Database } from "@world-ledger/db";
import { feedEntry, story } from "@world-ledger/db/schema/ledger";
import type { HomeView } from "@world-ledger/reader/views/story";
import { and, desc, eq, gt, gte, inArray, isNull, sql } from "drizzle-orm";

import { updateRecord } from "./rows";
import { inList, readerOf, viewState } from "./state";
import type { ViewState } from "./state";
import { loadStoriesToDraw } from "./story";

// Home ranks the stories that moved most recently. Until the projections land (story_card,
// ARCHITECTURE.md §7), cards are assembled from the stories' records on each read, so the number
// of stories considered is bounded.
const HOME_STORIES = 40;
// The feed reads three days back; the assembler groups and trims what comes.
const FEED_WINDOW_MS = 72 * 3_600_000;
const FEED_ROWS = 200;

/** The feed entries of the last three days, newest first, optionally for some stories only. */
export const loadFeed = async (
  state: ViewState,
  storyIds?: readonly string[]
): Promise<string[]> => {
  const since = new Date(state.records.capturedAt - FEED_WINDOW_MS);
  const rows = await state.db
    .select()
    .from(feedEntry)
    .where(
      and(
        gte(feedEntry.createdAt, since),
        eq(feedEntry.visibility, "visible"),
        storyIds ? inArray(feedEntry.storyId, inList(storyIds)) : undefined
      )
    )
    .orderBy(desc(feedEntry.createdAt))
    .limit(FEED_ROWS);
  state.records.updates.push(...rows.map(updateRecord));
  return rows.flatMap((r) => r.claimIds);
};

export const loadHomeView = async (
  db: Database,
  now = Date.now()
): Promise<HomeView> => {
  const state = viewState(db, now);
  const recent = await db
    .select({ id: story.id })
    .from(story)
    .where(
      and(
        gt(story.revision, 0),
        eq(story.visibility, "visible"),
        isNull(story.mergedInto)
      )
    )
    .orderBy(desc(sql`coalesce(${story.lastMaterialAt}, ${story.updatedAt})`))
    .limit(HOME_STORIES);
  const feedClaims = await loadFeed(state);
  const storyIds = [
    ...new Set([
      ...recent.map((r) => r.id),
      ...state.records.updates.map((u) => u.storyId),
    ]),
  ];
  await loadStoriesToDraw(state, storyIds, { extraClaims: feedClaims });
  return readerOf(state).home();
};

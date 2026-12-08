import type { Database } from "@world-ledger/db";
import { document, source } from "@world-ledger/db/schema/ingest";
import { claim, feedEntry, story } from "@world-ledger/db/schema/ledger";
import type { DayWork, HomeView } from "@world-ledger/views/views/story";
import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { updateRecord } from "./rows";
import { inList, readerOf, viewState } from "./state";
import type { ViewState } from "./state";
import { loadStoriesToDraw } from "./story";

// Home ranks the stories that moved most recently, written up or still on their working titles.
// Until the projections land (story_card, architecture.md §7), cards are assembled from the
// stories' records on each read, so the number of stories considered is bounded.
const HOME_STORIES = 40;
// The feed reads three days back; the assembler groups and trims what comes.
const FEED_WINDOW_MS = 72 * 3_600_000;
const FEED_ROWS = 200;

// Home's line on the ledger's own work covers the last day (design.md §5.2).
const DAY_MS = 86_400_000;

const readRow = z.array(
  z.object({ articles: z.number(), outlets: z.number(), regions: z.number() })
);
const filedRow = z.array(
  z.object({ claims: z.number(), disputed: z.number().nullable() })
);

/** What the ledger read and filed in the last day: both counts run on their time indexes. */
const loadDayWork = async (db: Database, now: number): Promise<DayWork> => {
  const since = new Date(now - DAY_MS);
  const [read, filed] = await Promise.all([
    db
      .select({
        articles: sql`count(*)`,
        outlets: sql`count(distinct ${document.sourceId})`,
        regions: sql`count(distinct ${source.bloc})`,
      })
      .from(document)
      .innerJoin(source, eq(source.id, document.sourceId))
      .where(
        and(gte(document.processedAt, since), eq(document.status, "processed"))
      ),
    db
      .select({
        claims: sql`count(*)`,
        disputed: sql`sum(${claim.label} = 'contested')`,
      })
      .from(claim)
      .where(
        and(
          gte(claim.createdAt, since),
          eq(claim.visibility, "visible"),
          isNull(claim.mergedInto)
        )
      ),
  ]);
  const [r] = readRow.parse(read);
  const [f] = filedRow.parse(filed);
  return {
    articles: r?.articles ?? 0,
    outlets: r?.outlets ?? 0,
    regions: r?.regions ?? 0,
    claims: f?.claims ?? 0,
    disputed: f?.disputed ?? 0,
  };
};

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
    .where(and(eq(story.visibility, "visible"), isNull(story.mergedInto)))
    .orderBy(desc(sql`coalesce(${story.lastMaterialAt}, ${story.updatedAt})`))
    .limit(HOME_STORIES);
  const feedClaims = await loadFeed(state);
  const storyIds = [
    ...new Set([
      ...recent.map((r) => r.id),
      ...state.records.updates.map((u) => u.storyId),
    ]),
  ];
  const [day] = await Promise.all([
    loadDayWork(db, now),
    loadStoriesToDraw(state, storyIds, { extraClaims: feedClaims }),
  ]);
  return { ...readerOf(state).home(), day };
};

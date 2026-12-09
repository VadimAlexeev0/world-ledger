import { loadEntityView, loadGraphView } from "@world-ledger/api/views/entity";
import { countUpdatesSince, loadFeedPage } from "@world-ledger/api/views/feed";
import { loadHomeView } from "@world-ledger/api/views/home";
import { loadPeek } from "@world-ledger/api/views/peek";
import { loadSearchView } from "@world-ledger/api/views/search";
import { loadStoryView } from "@world-ledger/api/views/story";
import { loadTopicView } from "@world-ledger/api/views/topic";
import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { joinFeedPages } from "@world-ledger/views/assemble/home";
import {
  fixtureEditorial,
  fixtureReader,
  fixtureRecords,
} from "@world-ledger/views/fixtures/reader";
import { createReader } from "@world-ledger/views/reader";
import type {
  FeedCursor,
  FeedGroup,
  HomeView,
} from "@world-ledger/views/views/story";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { capturedAt, seedLedger } from "../src/seed-ledger.ts";

// The read path end to end: the fixture ledger seeded into a local D1 with the real migrations,
// each view loaded from D1 by the API's loaders, must equal the same view assembled from the
// fixtures in memory. A view that differs is a view whose loader leaves a record out.

const SAUDI = "ent_0mve8zczvee4ec02174";
const SEARCH_PER_GROUP = 25;
let local: LocalD1;

beforeAll(async () => {
  local = await localD1();
  await seedLedger(local, 0);
  // The Ledger writer keeps a search row per name and alias; the fixtures have no aliases, so one
  // is added here, and every search below must still find Saudi Arabia once.
  await local.d1
    .prepare("insert into search (kind, id, text) values ('entity', ?, ?)")
    .bind(SAUDI, "Kingdom of Saudi Arabia")
    .run();
}, 60_000);

afterAll(async () => {
  await local.dispose();
});

const withoutDay = ({ day: _day, ...home }: HomeView) => home;

describe("views loaded from D1 equal the fixtures' views", () => {
  it("home", async () => {
    // The day's work is counted from the ledger's tables, which the assembler never sees.
    const { day, ...home } = await loadHomeView(local.db, capturedAt);
    expect(home).toEqual(withoutDay(fixtureReader.home()));
    expect(day).toEqual({
      articles: expect.any(Number),
      outlets: expect.any(Number),
      regions: expect.any(Number),
      claims: expect.any(Number),
      disputed: expect.any(Number),
    });
  });

  it.each(fixtureReader.storyIds())("story %s", async (id) => {
    expect(await loadStoryView(local.db, id, { now: capturedAt })).toEqual(
      fixtureReader.story(id)
    );
  });

  it.each(fixtureReader.topicIds())("topic %s", async (id) => {
    expect(await loadTopicView(local.db, id, capturedAt)).toEqual(
      fixtureReader.topic(id)
    );
  });

  it("entities in the news", { timeout: 60_000 }, async () => {
    const ids = fixtureReader
      .entityIds()
      .filter((id) => (fixtureReader.entity(id)?.stories.length ?? 0) > 0)
      .slice(0, 40);
    const views = await Promise.all(
      ids.map((id) => loadEntityView(local.db, id, { now: capturedAt }))
    );
    expect(views).toEqual(ids.map((id) => fixtureReader.entity(id)));
  });

  it.each([1, 2, 3])("the graph at reach %i", async (depth) => {
    const view = await loadGraphView(local.db, SAUDI, depth, capturedAt);
    const expected = fixtureReader.graph(SAUDI, depth);
    expect(view?.edges.map((e) => e.id).toSorted()).toEqual(
      expected?.edges.map((e) => e.id).toSorted()
    );
    expect(view?.nodes.map((n) => n.id).toSorted()).toEqual(
      expected?.nodes.map((n) => n.id).toSorted()
    );
  });

  const story = fixtureReader.story("st_houthi_strikes");
  const event = story?.events.at(-1);
  const peekTargets = [
    { type: "entity", id: SAUDI },
    { type: "story", id: "st_houthi_strikes" },
    { type: "event", id: event?.id ?? "" },
    { type: "claim", id: event?.claims[0]?.id ?? "" },
    {
      type: "relation",
      id: fixtureReader.entity(SAUDI)?.relations[0]?.id ?? "",
    },
    { type: "sentence", claimIds: story?.standfirst[1]?.claimIds ?? [] },
  ] as const;

  it.each(peekTargets)("the $type peek", async (target) => {
    expect(await loadPeek(local.db, target, capturedAt)).toEqual(
      fixtureReader.peek(target)
    );
  });
});

describe("the feed past the first page", () => {
  // Small pages, so moments are cut at their boundaries and must be joined again.
  const PAGE = 7;

  it("pages back from home to the oldest update, and the pages join into the whole feed", async () => {
    const home = await loadHomeView(local.db, capturedAt);
    let feed: FeedGroup[] = home.feed;
    let next: FeedCursor | null = home.feedNext;
    let pages = 0;
    while (next) {
      // oxlint-disable-next-line no-await-in-loop -- each page starts where the last ended
      const page = await loadFeedPage(local.db, next, PAGE, {}, capturedAt);
      feed = joinFeedPages(feed, page.groups);
      ({ next } = page);
      pages += 1;
    }
    expect(pages).toBeGreaterThan(1);
    expect(feed).toEqual(fixtureReader.feedPage());
  });

  it("counts the updates in a story, a topic or the whole ledger since a time", async () => {
    const all = fixtureReader.feedPage().flatMap((g) => g.items);
    const since = Math.min(...all.map((i) => i.at));
    expect(await countUpdatesSince(local.db, 0)).toBeGreaterThanOrEqual(
      all.length
    );
    expect(
      await countUpdatesSince(local.db, since, { storyId: "st_houthi_strikes" })
    ).toBeGreaterThan(0);
    expect(
      await countUpdatesSince(local.db, since, { topicId: "tp_russia_ukraine" })
    ).toBeGreaterThan(0);
    expect(await countUpdatesSince(local.db, capturedAt + 1)).toBe(0);
  });
});

describe("search over FTS5", () => {
  it.each(["saudi", "Houthi strike", "zelensky", "energy grid"])(
    "finds what the fixtures' word search finds for %s, grouped the same way",
    async (q) => {
      const view = await loadSearchView(
        local.db,
        q,
        SEARCH_PER_GROUP,
        capturedAt
      );
      // Everything the in-memory search finds, to check FTS5's best against.
      const all = fixtureReader.search(q, Number.MAX_SAFE_INTEGER);
      expect(view.groups.map((g) => g.kind)).toEqual(
        all.groups.map((g) => g.kind)
      );
      for (const group of view.groups) {
        const expected = all.groups.find((g) => g.kind === group.kind);
        const ids = new Set(expected?.hits.map((h) => h.ref.id));
        expect(
          group.hits.every((h) => ids.has(h.ref.id)),
          group.kind
        ).toBe(true);
        expect(group.hits.length).toBe(Math.min(SEARCH_PER_GROUP, ids.size));
        expect(new Set(group.hits.map((h) => h.ref.id)).size).toBe(
          group.hits.length
        );
        expect(group.total, `${group.kind} total`).toBe(ids.size);
      }
    }
  );

  it("answers nothing for a query with no words", async () => {
    expect(await loadSearchView(local.db, " * ", 5)).toEqual({
      query: " * ",
      groups: [],
    });
  });
});

describe("a story edited again, loaded from D1", () => {
  // 9 Dec: Russia's page titled a story "test", its first edition's placeholder, though its second
  // had replaced it. The title subquery compared the edition's revision with itself.
  const ID = "st_houthi_strikes";
  const RETITLED = "Houthis strike Saudi Arabia again";
  let edited: LocalD1;

  beforeAll(async () => {
    edited = await localD1();
    await seedLedger(edited, 0);
    await edited.d1.batch([
      edited.d1
        .prepare(
          `insert into edition (subject_kind, subject_id, revision, body, created_at)
           select subject_kind, subject_id, revision + 1, json_set(body, '$.title', ?), created_at + 1
           from edition where subject_kind = 'story' and subject_id = ?`
        )
        .bind(RETITLED, ID),
      edited.d1
        .prepare("update story set revision = revision + 1 where id = ?")
        .bind(ID),
    ]);
  }, 60_000);

  afterAll(async () => {
    await edited.dispose();
  });

  it("titles it from its current edition on an entity's page", async () => {
    const view = await loadEntityView(edited.db, SAUDI, { now: capturedAt });
    const titles = new Set(
      view?.timeline.filter((e) => e.storyId === ID).map((e) => e.storyTitle)
    );
    expect([...titles]).toEqual([RETITLED]);
  });
});

describe("an entity's line set by the owner, loaded from D1", () => {
  // 9 Dec: a state's page shows Wikidata's line, so a line the owner set showed nowhere unless pages
  // knew it was the owner's. An undo puts Wikidata's line back.
  const LINE = "Kingdom on the Arabian Peninsula";
  let lined: LocalD1;

  beforeAll(async () => {
    lined = await localD1();
    await seedLedger(lined, 0);
    await lined.d1.batch([
      lined.d1
        .prepare("update entity set description = ? where id = ?")
        .bind(LINE, SAUDI),
      lined.d1
        .prepare(
          `insert into correction (id, subject_kind, subject_id, action, payload, status, author, decided_at)
           values ('cor_line', 'entity', ?, 'audit_edit', json_object('fix', 'describe', 'entityId', ?, 'before', 'country in West Asia', 'after', ?), 'applied', 'owner', 1)`
        )
        .bind(SAUDI, SAUDI, LINE),
    ]);
  }, 60_000);

  afterAll(async () => {
    await lined.dispose();
  });

  it("shows the owner's line on a state's page, and Wikidata's again once undone", async () => {
    const view = await loadEntityView(lined.db, SAUDI, { now: capturedAt });
    expect(view?.line).toBe(LINE);
    await lined.d1
      .prepare(
        `insert into correction (id, subject_kind, subject_id, action, payload, status, author, decided_at)
         values ('cor_undo', 'entity', ?, 'undo', json_object('undoes', 'cor_line'), 'applied', 'owner', 2)`
      )
      .bind(SAUDI)
      .run();
    const undone = await loadEntityView(lined.db, SAUDI, { now: capturedAt });
    expect(undone?.line).toBe("country in West Asia");
  });
});

describe("a story before its first edition, loaded from D1", () => {
  // The Egypt story as the reader files it: its records and a working title, no edition yet.
  const ID = "st_egypt_saudi";
  const WORKING_TITLE = "Egypt offers to defend Saudi Arabia";
  const expected = createReader(
    {
      ...fixtureRecords,
      stories: fixtureRecords.stories.map((s) =>
        s.id === ID
          ? { ...s, title: WORKING_TITLE, edited: false, eventHeadlines: {} }
          : s
      ),
    },
    {
      ...fixtureEditorial,
      stories: fixtureEditorial.stories.filter((s) => s.id !== ID),
    }
  );
  let unedited: LocalD1;

  beforeAll(async () => {
    unedited = await localD1();
    await seedLedger(unedited, 0);
    await unedited.d1.batch([
      unedited.d1
        .prepare(
          "delete from edition where subject_kind = 'story' and subject_id = ?"
        )
        .bind(ID),
      unedited.d1
        .prepare("update story set revision = 0, title = ? where id = ?")
        .bind(WORKING_TITLE, ID),
    ]);
  }, 60_000);

  afterAll(async () => {
    await unedited.dispose();
  });

  it("draws its page, home and its peek as the assembler does", async () => {
    expect(await loadStoryView(unedited.db, ID, { now: capturedAt })).toEqual(
      expected.story(ID)
    );
    expect(withoutDay(await loadHomeView(unedited.db, capturedAt))).toEqual(
      withoutDay(expected.home())
    );
    expect(
      await loadPeek(unedited.db, { type: "story", id: ID }, capturedAt)
    ).toEqual(expected.peek({ type: "story", id: ID }));
  });

  it("stays off home and out of the feed's pages until it is written up", async () => {
    const home = await loadHomeView(unedited.db, capturedAt);
    expect([...home.top, ...home.more].map((c) => c.id)).not.toContain(ID);
    expect(home.feed.map((g) => g.storyId)).not.toContain(ID);
    // One page large enough for every update the fixtures hold.
    const page = await loadFeedPage(
      unedited.db,
      { at: capturedAt + 1, id: "" },
      500,
      {},
      capturedAt
    );
    expect(page.groups.length).toBeGreaterThan(0);
    expect(page.groups.map((g) => g.storyId)).not.toContain(ID);
  });
});

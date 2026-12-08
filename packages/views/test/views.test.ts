import { describe, expect, it } from "vitest";

import {
  fixtureEditorial,
  fixtureReader,
  fixtureRecords,
} from "../fixtures/reader";
import { holesIn, packTiles } from "../src/pack";
import { createReader } from "../src/reader";
import type { Tile } from "../src/tiles";
import { entityViewSchema, graphViewSchema } from "../src/views/entity";
import { peekSchema } from "../src/views/peek";
import { searchViewSchema } from "../src/views/search";
import { homeViewSchema, storyViewSchema } from "../src/views/story";
import { topicViewSchema } from "../src/views/topic";

// Every view the fixtures assemble must pass the schema the API validates its answers against.

const SAUDI = "ent_0mve8zczvee4ec02174";

const packsWhole = (tiles: Tile[]) => {
  for (const columns of [4, 2]) {
    expect(holesIn(packTiles(tiles, columns), columns)).toEqual([]);
  }
};

describe("views", () => {
  it("home matches its schema", () => {
    expect(() => homeViewSchema.parse(fixtureReader.home())).not.toThrow();
  });

  for (const id of fixtureReader.storyIds()) {
    it(`story ${id} matches its schema`, () => {
      expect(() =>
        storyViewSchema.parse(fixtureReader.story(id))
      ).not.toThrow();
    });
  }

  for (const id of fixtureReader.topicIds()) {
    it(`topic ${id} matches its schema and packs whole`, () => {
      const topic = fixtureReader.topic(id);
      expect(() => topicViewSchema.parse(topic)).not.toThrow();
      packsWhole(topic?.glance ?? []);
    });
  }

  it("every entity in a story matches its schema and packs whole", () => {
    const ids = new Set(
      fixtureReader
        .storyIds()
        .flatMap(
          (id) =>
            fixtureReader
              .story(id)
              ?.events.flatMap((e) =>
                e.claims.flatMap((c) =>
                  c.asserters.flatMap((p) => (p.entityId ? [p.entityId] : []))
                )
              ) ?? []
        )
    );
    expect(ids.size).toBeGreaterThan(10);
    for (const id of ids) {
      const entity = fixtureReader.entity(id);
      expect(() => entityViewSchema.parse(entity)).not.toThrow();
      packsWhole(entity?.glance ?? []);
    }
  });

  it("graph, peeks and search match their schemas", () => {
    expect(() =>
      graphViewSchema.parse(fixtureReader.graph(SAUDI, 3))
    ).not.toThrow();
    const story = fixtureReader.story("st_houthi_strikes");
    const [event] = story?.events ?? [];
    const [claim] = event?.claims ?? [];
    const relation = fixtureReader.entity(SAUDI)?.relations[0];
    const targets = [
      { type: "entity", id: SAUDI },
      { type: "story", id: "st_houthi_strikes" },
      { type: "event", id: event?.id ?? "" },
      { type: "claim", id: claim?.id ?? "" },
      { type: "relation", id: relation?.id ?? "" },
      { type: "sentence", claimIds: story?.standfirst[0]?.claimIds ?? [] },
    ] as const;
    for (const target of targets) {
      const peek = fixtureReader.peek(target);
      expect(peek, target.type).not.toBeNull();
      expect(() => peekSchema.parse(peek)).not.toThrow();
    }
    expect(() =>
      searchViewSchema.parse(fixtureReader.search("saudi"))
    ).not.toThrow();
  });
});

describe("references", () => {
  it("lead an event to its story and a claim to its event", () => {
    const refs = fixtureReader
      .storyIds()
      .flatMap((id) => fixtureReader.story(id)?.standfirst ?? [])
      .flatMap((s) => s.segments)
      .flatMap((s) => (s.kind === "ref" ? [s.ref] : []));
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      if (ref.type === "event" || ref.type === "claim") {
        expect(ref.storyId).toMatch(/^st_/u);
      }
    }
  });
});

describe("entity", () => {
  it("draws its relations, news, record and timeline as tiles", () => {
    const kinds = fixtureReader
      .entity(SAUDI)
      ?.glance.map((t) => t.content.kind);
    expect(kinds).toEqual(["actors", "news", "record", "timeline"]);
  });

  it("counts a track record by standing, with examples behind each count", () => {
    const record = fixtureReader.entity(SAUDI)?.trackRecord;
    expect(record).not.toBeNull();
    const counted = Object.values(record?.counts ?? {}).reduce(
      (a, b) => a + b,
      0
    );
    expect(counted).toBe(record?.total);
    for (const list of Object.values(record?.examples ?? {})) {
      expect(list.length).toBeLessThanOrEqual(5);
    }
  });
});

describe("topic", () => {
  it("lays its stories on one arc, oldest first", () => {
    const arc = fixtureReader
      .topic("tp_russia_ukraine")
      ?.blocks.find((b) => b.kind === "arc");
    const stories = arc?.kind === "arc" ? arc.stories : [];
    expect(stories.length).toBe(3);
    for (const [i, s] of stories.entries()) {
      expect(s.start).toBeLessThanOrEqual(s.end);
      expect(s.start).toBeGreaterThanOrEqual(stories[i - 1]?.start ?? 0);
    }
  });

  it("merges figures over time across stories by measure and party", () => {
    const series = fixtureReader
      .topic("tp_russia_ukraine")
      ?.blocks.filter((b) => b.kind === "figures_over_time");
    expect(series?.length).toBeGreaterThan(0);
    for (const block of series ?? []) {
      if (block.kind === "figures_over_time") {
        expect(block.series.length).toBeLessThanOrEqual(3);
        const names = block.series.map((s) => s.name);
        expect(new Set(names).size).toBe(names.length);
      }
    }
  });

  it("folds settled stories apart from developing ones", () => {
    const topic = fixtureReader.topic("tp_canada_unity");
    expect(topic?.status).toBe("settled");
    expect(topic?.stories).toEqual([]);
    expect(topic?.ended.length).toBe(1);
  });

  it("draws no arc for a single story", () => {
    const blocks = fixtureReader.topic("tp_canada_unity")?.blocks ?? [];
    expect(blocks.some((b) => b.kind === "arc")).toBe(false);
  });

  it("stands in the latest story's first line for a missing arc summary", () => {
    expect(fixtureReader.topic("tp_saudi_houthi")?.summary.length).toBe(1);
  });
});

describe("a correction after publishing", () => {
  const ID = "st_egypt_saudi";
  const AT = fixtureRecords.capturedAt - 3_600_000;
  const story = fixtureEditorial.stories.find((s) => s.id === ID);
  const [first, ...rest] = story?.standfirst ?? [];
  const corrected = createReader(
    {
      ...fixtureRecords,
      updates: [
        ...fixtureRecords.updates,
        {
          id: "up_correction",
          storyId: ID,
          eventId: null,
          kind: "correction",
          headline: "The toll is the ministry's figure, not established",
          claimIds: [],
          at: AT,
        },
      ],
    },
    {
      ...fixtureEditorial,
      stories: fixtureEditorial.stories.map((s) =>
        s.id === ID && first
          ? {
              ...s,
              standfirst: [
                {
                  ...first,
                  check: {
                    status: "corrected" as const,
                    reason:
                      "The toll is the ministry's figure, not established",
                    before: "An earlier [wording](ent_wording).",
                    at: AT,
                  },
                },
                ...rest,
              ],
            }
          : s
      ),
    }
  );

  it("is listed as a correction, apart from the editor's own revisions, and reaches the feed", () => {
    const view = corrected.story(ID);
    expect(() => storyViewSchema.parse(view)).not.toThrow();
    expect(view?.checks.corrected).toEqual([
      expect.objectContaining({ before: "An earlier wording.", at: AT }),
    ]);
    expect(view?.checks.revised.map((r) => r.before)).not.toContain(
      "An earlier wording."
    );
    expect(view?.standfirst[0]?.check).toMatchObject({
      status: "corrected",
      before: "An earlier wording.",
    });
    const line = corrected
      .home()
      .feed.flatMap((g) => g.items)
      .find((i) => i.id === "up_correction");
    expect(line).toMatchObject({ change: "correction", eventId: null });
  });
});

/** The fixtures with one story as the reader filed it: a working title, its records, no edition. */
const withoutEdition = (id: string, workingTitle: string) =>
  createReader(
    {
      ...fixtureRecords,
      stories: fixtureRecords.stories.map((s) =>
        s.id === id
          ? { ...s, title: workingTitle, edited: false, eventHeadlines: {} }
          : s
      ),
    },
    {
      ...fixtureEditorial,
      stories: fixtureEditorial.stories.filter((s) => s.id !== id),
    }
  );

describe("a story before its first edition", () => {
  const ID = "st_egypt_saudi";
  const WORKING_TITLE =
    "Egypt offers to defend Saudi Arabia against Houthi attacks";
  const reader = withoutEdition(ID, WORKING_TITLE);

  it("has a page: its working title, its events and claims, and who reports it", () => {
    const story = reader.story(ID);
    expect(() => storyViewSchema.parse(story)).not.toThrow();
    expect(story).toMatchObject({
      title: WORKING_TITLE,
      edited: false,
      lead: null,
      template: null,
      standfirst: [],
      checks: { checked: 0, revised: [] },
    });
    // The same events and claims, headlined as filed: the editor's shorter headlines come with
    // an edition.
    const edited = fixtureReader.story(ID)?.events ?? [];
    expect(story?.events.map((e) => e.id)).toEqual(edited.map((e) => e.id));
    expect(story?.events.map((e) => e.claims)).toEqual(
      edited.map((e) => e.claims)
    );
    expect(story?.events.map((e) => e.headline)).not.toEqual(
      edited.map((e) => e.headline)
    );
    expect(story?.blocks.map((b) => b.kind)).toEqual(["sources"]);
    expect(story?.graphCenter).not.toBeNull();
  });

  it("stays off the home page until it is written up", () => {
    const home = reader.home();
    expect(() => homeViewSchema.parse(home)).not.toThrow();
    const cards = [...home.top, ...home.more];
    expect(cards.map((c) => c.id)).not.toContain(ID);
    expect(cards.every((c) => c.edited)).toBe(true);
    expect(home.feed.filter((g) => g.storyId === ID)).toHaveLength(0);
    expect(fixtureReader.home().feed.map((g) => g.storyId)).toContain(ID);
  });

  it("peeks, is found by its working title, and counts in its parties' news", () => {
    expect(reader.peek({ type: "story", id: ID })).toMatchObject({
      type: "story",
      story: { title: WORKING_TITLE, edited: false, lead: null },
    });
    const found = reader.search("Egypt offers");
    expect(found.groups.find((g) => g.kind === "story")?.hits[0]?.ref).toEqual({
      type: "story",
      id: ID,
    });
    expect(reader.entity(SAUDI)?.stories.map((s) => s.id)).toContain(ID);
  });

  it("keeps its scheduled events out of the calendar until an editor writes its what's next", () => {
    const { upcoming } = withoutEdition(
      "st_sanctions_thaw",
      "Sanctions eased"
    ).home();
    expect(upcoming.map((u) => u.storyId)).not.toContain("st_sanctions_thaw");
  });
});

describe("connected stories", () => {
  it("lists a story linked both ways once, with this story's own link", () => {
    const [a, b] = fixtureReader.storyIds();
    if (!(a && b)) {
      throw new Error("the fixture has two stories");
    }
    const reader = createReader(
      {
        ...fixtureRecords,
        storyLinks: [
          { fromStoryId: b, toStoryId: a, type: "related" },
          { fromStoryId: a, toStoryId: b, type: "related" },
        ],
      },
      fixtureEditorial
    );
    expect(reader.story(a)?.related).toEqual([
      expect.objectContaining({ id: b, via: "related", outgoing: true }),
    ]);
  });
});

describe("home's coming up", () => {
  // design.md §5.2: the next four weeks, eight items at most.
  it("keeps to the next four weeks and eight items", () => {
    const { now, upcoming } = fixtureReader.home();
    const horizon = now + 28 * 86_400_000;
    expect(upcoming.length).toBeLessThanOrEqual(8);
    expect(upcoming.every((u) => Date.parse(u.at) <= horizon)).toBe(true);
  });
});

describe("home's disputes", () => {
  // design.md §5.2: up to four, one per story, each with two sides or more.
  it("draws one dispute from each of the heaviest stories that has one", () => {
    const { disputes } = fixtureReader.home();
    expect(disputes.length).toBeGreaterThan(0);
    expect(disputes.length).toBeLessThanOrEqual(4);
    expect(new Set(disputes.map((d) => d.storyId)).size).toBe(disputes.length);
    for (const { tile } of disputes) {
      expect(tile.content.kind).toBe("dispute");
      expect(
        tile.content.kind === "dispute" && tile.content.accounts.length
      ).toBeGreaterThan(1);
    }
  });
});

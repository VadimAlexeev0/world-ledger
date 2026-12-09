import { describe, expect, it } from "vitest";

import { fixtureEditorial, fixtureReader } from "../fixtures/reader";
import type { TileSize } from "../src/contract";
import { holesIn, packTiles } from "../src/pack";
import { coverOf, extentOf, tilesOf } from "../src/tiles";
import type { Tile } from "../src/tiles";

const tile = (id: string, ...sizes: TileSize[]): Tile => ({
  id,
  block: -1,
  sizes,
  content: { kind: "coverage", outlets: [], silentBlocs: [] },
});

const filler = tile("filler", "S", "M");

const shape = (tiles: Tile[], columns = 4) =>
  packTiles(tiles, columns, [filler]).map(
    (p) => `${p.tile.id}:${p.size}@${p.row},${p.column}`
  );

describe("packTiles", () => {
  it("gives a full-width tile a band of its own", () => {
    expect(
      shape([tile("t", "W", "L"), tile("a", "M"), tile("b", "M")])
    ).toEqual(["t:W@0,0", "a:M@1,0", "b:M@1,2"]);
  });

  it("fills the half beside a large tile, then alternates sides", () => {
    expect(
      shape([
        tile("map", "L", "M"),
        tile("a", "M"),
        tile("b", "S"),
        tile("c", "S"),
        tile("net", "L", "XL"),
        tile("d", "M"),
        tile("e", "M"),
      ])
    ).toEqual([
      "map:L@0,0",
      "a:M@0,2",
      "b:S@1,2",
      "c:S@1,3",
      "d:M@2,0",
      "net:L@2,2",
      "e:M@3,0",
    ]);
  });

  it("puts two large tiles side by side", () => {
    expect(shape([tile("a", "L"), tile("b", "L")])).toEqual([
      "a:L@0,0",
      "b:L@0,2",
    ]);
  });

  it("grows a lone large tile across the grid when it can", () => {
    expect(shape([tile("net", "L", "XL")])).toEqual(["net:XL@0,0"]);
  });

  it("shrinks a large tile into a strip when only one row sits beside it", () => {
    expect(
      shape([tile("map", "L", "M"), tile("a", "S"), tile("b", "S")])
    ).toEqual(["map:M@0,0", "a:S@0,2", "b:S@0,3"]);
  });

  it("closes a short strip by growing tiles, then with a filler", () => {
    expect(shape([tile("a", "M", "W")])).toEqual(["a:W@0,0"]);
    expect(shape([tile("a", "S"), tile("b", "S"), tile("c", "S")])).toEqual([
      "a:S@0,0",
      "b:S@0,1",
      "c:S@0,2",
      "filler:S@0,3",
    ]);
  });

  it("with no filler, pulls forward the first tile that closes a gap", () => {
    // 9 Dec: a story's one date sat beside an empty half-row while its web and coverage waited.
    const placed = packTiles(
      [tile("next", "M"), tile("web", "L", "W"), tile("cov", "M", "W")],
      4,
      []
    ).map((p) => `${p.tile.id}:${p.size}@${p.row},${p.column}`);
    expect(placed).toEqual(["next:M@0,0", "cov:M@0,2", "web:W@1,0"]);
  });

  it("maps sizes onto a phone grid", () => {
    expect(extentOf("L", 2)).toEqual([2, 2]);
    expect(extentOf("W", 2)).toEqual([2, 1]);
    expect(
      shape(
        [tile("a", "S"), tile("m", "L", "M"), tile("b", "S"), tile("c", "S")],
        2
      )
    ).toEqual(["a:S@0,0", "filler:S@0,1", "m:L@1,0", "b:S@3,0", "c:S@3,1"]);
  });
});

describe("glance of every fixture story", () => {
  for (const id of fixtureReader.storyIds()) {
    const story = fixtureReader.story(id);
    for (const columns of [4, 2]) {
      it(`${id} packs without holes on ${columns} columns`, () => {
        const fillers = story?.glance.some((t) => t.content.kind === "coverage")
          ? []
          : [filler];
        const placements = packTiles(story?.glance ?? [], columns, fillers);
        expect(holesIn(placements, columns)).toEqual([]);
      });
    }
  }
});

// design.md §6: a figure stands for a story only when its standfirst states it.
const standfirstOf = (id: string) =>
  new Set(
    fixtureEditorial.stories
      .find((s) => s.id === id)
      ?.standfirst.flatMap((s) => s.cites)
  );

describe("a card's cover", () => {
  it("is a figure only when the standfirst states it", () => {
    for (const id of fixtureReader.storyIds()) {
      const cover = fixtureReader.story(id)?.cover?.content;
      if (cover?.kind === "figure") {
        expect(standfirstOf(id).has(cover.claim.id)).toBe(true);
      }
    }
  });

  it("passes over a figure the standfirst leaves out", () => {
    const egypt = fixtureReader.story("st_egypt_saudi");
    const figures = (egypt?.glance ?? []).flatMap((t) =>
      t.content.kind === "figure" ? [t] : []
    );
    expect(figures.length).toBeGreaterThan(0);
    const unstated = figures.filter(
      (t) =>
        t.content.kind === "figure" &&
        !standfirstOf("st_egypt_saudi").has(t.content.claim.id)
    );
    expect(coverOf(unstated, standfirstOf("st_egypt_saudi"))).toBeNull();
  });
});

describe("a topic's key actors", () => {
  // design.md §5.2: a web of at least two ties the topic's reporting states.
  it("draw only reported ties, and at least two of them", () => {
    for (const id of fixtureReader.topicIds()) {
      const actors = fixtureReader
        .topic(id)
        ?.blocks.find((b) => b.kind === "actors");
      if (actors?.kind === "actors") {
        expect(actors.edges.length).toBeGreaterThanOrEqual(2);
        expect(actors.edges.every((e) => e.basis === "claims")).toBe(true);
      }
    }
  });
});

describe("a card's timeline cover", () => {
  // design.md §6: one event is a line the card's own headline already gives.
  it("needs two events or more", () => {
    const timeline = fixtureReader
      .storyIds()
      .flatMap((id) => fixtureReader.story(id)?.glance ?? [])
      .find((t) => t.content.kind === "timeline");
    expect(timeline?.content.kind).toBe("timeline");
    if (timeline?.content.kind !== "timeline") {
      return;
    }
    const single = {
      ...timeline,
      content: {
        ...timeline.content,
        entries: timeline.content.entries.slice(0, 1),
      },
    };
    expect(coverOf([single], new Set())).toBeNull();
    expect(coverOf([timeline], new Set())).toBe(timeline);
  });
});

const timelineEntry = (eventId: string) => ({
  eventId,
  storyId: "st_1",
  when: { at: Date.UTC(2026, 0, 12), precision: "month" as const },
  headline: "Somalia's cabinet cancels defence and port agreements",
  place: null,
  background: false,
  scheduled: false,
  standing: "uncorroborated" as const,
  sources: 1,
});

const timelineOf = (steps: number) => ({
  kind: "timeline" as const,
  caption: "The wider dispute",
  size: null,
  entries: Array.from({ length: steps }, (_, i) => timelineEntry(`ev_${i}`)),
});

describe("a short timeline", () => {
  // design.md §6: fewer than three steps tell no sequence worth a picture (9 Dec: 53 of 55
  // stories opened on a timeline, most of two dates).
  it("draws no tile under three steps, where three draw one", () => {
    expect(tilesOf([timelineOf(1)])).toEqual([]);
    expect(tilesOf([timelineOf(2)])).toEqual([]);
    expect(tilesOf([timelineOf(3)])).toHaveLength(1);
  });
});

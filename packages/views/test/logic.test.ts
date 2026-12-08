import { describe, expect, it } from "vitest";

import { fixtureReader } from "../fixtures/reader";
import { joinFeedPages } from "../src/assemble/home";
import { joinedOnly } from "../src/assemble/visuals";
import {
  dateLeaf,
  figureText,
  formatPartialDate,
  formatQuantity,
  formatWhen,
  quoted,
  storyLinkPhrase,
} from "../src/format";
import { fitGraph, layoutGraph, placeNames } from "../src/geometry/graph";
import { hitsAny } from "../src/geometry/peek";
import {
  activeAt,
  dateBound,
  filterGraph,
  relationTypesIn,
  timeSpanOf,
} from "../src/graph-filter";
import { ftsQuery, matchesWords, queryWords } from "../src/search";
import {
  combineStandings,
  standingOf,
  standings,
  standingsIn,
} from "../src/standing";
import { tilesOf } from "../src/tiles";
import type { FeedGroup, FeedItem } from "../src/views/story";

const NOW = Date.UTC(2026, 9, 20);

describe("standings", () => {
  it("take the weakest standing a statement rests on", () => {
    expect(combineStandings([])).toBe("uncorroborated");
    expect(combineStandings(["established", "established"])).toBe(
      "established"
    );
    expect(combineStandings(["established", "one_bloc"])).toBe("one_bloc");
    expect(combineStandings(["one_bloc", "uncorroborated"])).toBe(
      "uncorroborated"
    );
    expect(combineStandings(["doubtful", "uncorroborated"])).toBe("doubtful");
    expect(combineStandings(["established", "disputed", "doubtful"])).toBe(
      "disputed"
    );
  });

  it("show a claim no editor has judged as not yet judged, below conflict and doubt", () => {
    expect(standingOf(null)).toBe("unjudged");
    expect(standingOf("unverified")).toBe("uncorroborated");
    expect(combineStandings(["established", "unjudged"])).toBe("unjudged");
    expect(combineStandings(["uncorroborated", "unjudged"])).toBe("unjudged");
    expect(combineStandings(["disputed", "unjudged"])).toBe("disputed");
  });

  it("find every standing a view holds, so a key lists only the glyphs it shows", () => {
    const block = {
      kind: "timeline",
      steps: [
        { standing: "established", claims: [{ standing: "unjudged" }] },
        { standing: "disputed", label: "standing" },
      ],
    };
    expect([...standingsIn(block)].toSorted()).toEqual([
      "disputed",
      "established",
      "unjudged",
    ]);
    expect(standingsIn({ standing: "something else" }).size).toBe(0);
  });
});

describe("dates of relations", () => {
  it("read partial dates as the first or last moment they cover", () => {
    expect(dateBound("2015", "start")).toBe(Date.UTC(2015, 0, 1));
    expect(dateBound("2015", "end")).toBe(Date.UTC(2016, 0, 1) - 1);
    expect(dateBound("2026-10", "end")).toBe(Date.UTC(2026, 10, 1) - 1);
    expect(dateBound("2026-10-17", "start")).toBe(Date.UTC(2026, 9, 17));
    expect(dateBound("2026-10-17", "end")).toBe(Date.UTC(2026, 9, 18) - 1);
    expect(dateBound("soon", "start")).toBeNull();
    expect(dateBound(null, "end")).toBeNull();
  });

  it("hold a relation from its start to its end, open where undated", () => {
    const r = { validFrom: "2026-08", validTo: "2026-09" };
    expect(activeAt(r, Date.UTC(2026, 6, 31))).toBe(false);
    expect(activeAt(r, Date.UTC(2026, 7, 1))).toBe(true);
    expect(activeAt(r, Date.UTC(2026, 8, 30, 23))).toBe(true);
    expect(activeAt(r, Date.UTC(2026, 9, 1))).toBe(false);
    expect(activeAt({ validFrom: null, validTo: null }, 0)).toBe(true);
  });
});

describe("graph filters", () => {
  const view = fixtureReader.graph("ent_0mve8zczvee4ec02174", 2);
  const all = new Set(standings);

  it("come with positions settled on the server, which fit as the browser would lay them out", () => {
    if (!view) {
      throw new Error("The fixture has no graph around Saudi Arabia");
    }
    const ids = view.nodes.map((n) => n.id);
    expect(Object.keys(view.positions).toSorted()).toEqual(ids.toSorted());
    const fitted = fitGraph(
      new Map(Object.entries(view.positions)),
      ids,
      1200,
      800
    );
    const laid = layoutGraph(
      ids,
      view.edges.map((e) => ({ source: e.subject.id, target: e.object.id })),
      1200,
      800,
      view.center.id
    );
    for (const id of ids) {
      // The server rounds to whole units; fitted, that moves an entity a pixel or two at most.
      expect(
        Math.abs((fitted.get(id)?.x ?? 0) - (laid.get(id)?.x ?? 0))
      ).toBeLessThan(3);
      expect(
        Math.abs((fitted.get(id)?.y ?? 0) - (laid.get(id)?.y ?? 0))
      ).toBeLessThan(3);
    }
  });

  it("keep everything when nothing is filtered out", () => {
    expect(view).not.toBeNull();
    if (!view) {
      return;
    }
    const kept = filterGraph(view, { standings: all, types: null, at: null });
    expect(kept.edges.length).toBe(view.edges.length);
    expect(kept.nodes.length).toBe(view.nodes.length);
  });

  it("drop entities no longer reachable from the centre", () => {
    if (!view) {
      return;
    }
    const kept = filterGraph(view, {
      standings: all,
      types: new Set(["at_war_with"]),
      at: null,
    });
    expect(kept.edges.every((e) => e.type === "at_war_with")).toBe(true);
    const ids = new Set(kept.nodes.map((n) => n.id));
    for (const e of kept.edges) {
      expect(ids.has(e.subject.id) && ids.has(e.object.id)).toBe(true);
    }
    expect(kept.nodes.length).toBeLessThan(view.nodes.length);
  });

  it("show only the relations in force on a date", () => {
    if (!view) {
      return;
    }
    const at = Date.UTC(2026, 7, 1);
    const kept = filterGraph(view, { standings: all, types: null, at });
    expect(kept.edges.every((e) => activeAt(e, at))).toBe(true);
    expect(kept.edges.length).toBeLessThan(view.edges.length);
  });

  it("span the dated relations and count the types", () => {
    if (!view) {
      return;
    }
    const span = timeSpanOf(view.edges, NOW);
    expect(span?.end).toBe(NOW);
    expect(span?.start).toBe(Date.UTC(2026, 6, 1));
    const types = relationTypesIn(view.edges);
    expect(types[0]?.count).toBeGreaterThanOrEqual(types.at(-1)?.count ?? 0);
  });
});

describe("search queries", () => {
  it("keep words only, each a required prefix", () => {
    expect(queryWords('Saudi "air" strikes*')).toEqual([
      "saudi",
      "air",
      "strikes",
    ]);
    expect(ftsQuery("Saudi air")).toBe('"saudi"* "air"*');
    expect(ftsQuery("a")).toBeNull();
    expect(ftsQuery("  ")).toBeNull();
    expect(ftsQuery("NEAR(a b) OR x:y")).toBe('"near"* "or"*');
    expect(ftsQuery("Zelensky 2026")).toBe('"zelensky"* "2026"*');
  });

  it("match texts where every word starts a word", () => {
    expect(matchesWords("Saudi air strikes widen", ["sau", "str"])).toBe(true);
    expect(matchesWords("Saudi air strikes widen", ["audi"])).toBe(false);
  });
});

const q = (
  value: number,
  bound: "exact" | "about" | "at_least",
  measure = "people"
) => ({
  quantity: { value, upper: null, bound, measure },
});

describe("second tap on a name", () => {
  // A name wrapped over two lines: the end of one line and the start of the next.
  const lines = [
    { top: 100, right: 380, bottom: 120, left: 300 },
    { top: 124, right: 60, bottom: 144, left: 16 },
  ];

  it("lands on the name on either of its lines", () => {
    expect(hitsAny(lines, 340, 110)).toBe(true);
    expect(hitsAny(lines, 20, 130)).toBe(true);
  });

  it("misses between the lines and beside them", () => {
    expect(hitsAny(lines, 340, 122)).toBe(false);
    expect(hitsAny(lines, 200, 110)).toBe(false);
    expect(hitsAny([], 0, 0)).toBe(false);
  });
});

describe("format", () => {
  it("writes a relation's date at the precision it was reported", () => {
    expect(formatPartialDate("2015")).toBe("2015");
    expect(formatPartialDate("2026-10")).toBe("Oct 2026");
    expect(formatPartialDate("2026-10-17")).toBe("17 Oct 2026");
    expect(formatPartialDate("autumn")).toBe("autumn");
  });

  it("writes figures with their bound and currency", () => {
    expect(figureText(q(12, "about"))).toBe("~12");
    expect(figureText(q(40, "at_least"))).toBe("40+");
    expect(figureText(q(11_000_000_000, "about", "US dollars"))).toBe("~$11bn");
    expect(
      figureText(q(24_520_000_000, "exact", "British pounds borrowed"))
    ).toBe("£24.5bn");
    expect(figureText(q(3.5, "exact", "percent annual inflation rate"))).toBe(
      "3.5%"
    );
    expect(figureText(q(40, "at_least", "per cent of voters"))).toBe("40%+");
    expect(figureText(q(2, "exact", "percentage points cut"))).toBe("2");
    expect(figureText(q(500, "exact", "Indian rupees per litre"))).toBe("₹500");
    expect(
      figureText(
        q(
          300_000_000_000,
          "at_least",
          "Turkish lira in unmet redemption demands"
        )
      )
    ).toBe("₺300bn+");
    expect(figureText(q(250_000_000, "exact", "naira fee"))).toBe("₦250m");
    expect(figureText(q(5, "exact", "Canadian dollars"))).toBe("C$5");
    expect(
      formatQuantity({ value: 12, upper: 15, bound: "exact", measure: "" })
    ).toBe("12–15");
  });

  it("writes dates no finer than the record knows", () => {
    const at = Date.UTC(2026, 2, 14);
    expect(formatWhen({ at, precision: "day" }, NOW)).toBe("14 Mar");
    expect(formatWhen({ at, precision: "month" }, NOW)).toBe("Mar 2026");
    expect(
      formatWhen({ at: Date.UTC(2015, 2, 14), precision: "day" }, NOW)
    ).toBe("14 Mar 2015");
    expect(dateLeaf("2026-10-27", "day")).toEqual(["27", "Oct"]);
    expect(dateLeaf("2026-11-01", "month")).toEqual(["Nov", "2026"]);
  });

  it("keeps quotes verbatim inside our marks", () => {
    expect(quoted("“We will only defend Saudi Arabia,”")).toBe(
      "“We will only defend Saudi Arabia,”"
    );
    expect(quoted("will only defend")).toBe("“…will only defend”");
  });

  it("reads a story link from either side", () => {
    expect(storyLinkPhrase("follows", true)).toBe("Follows");
    expect(storyLinkPhrase("follows", false)).toBe("Followed by");
  });
});

const HOUR = 3_600_000;
const item = (id: string, storyId: string, at: number): FeedItem => ({
  id,
  at,
  storyId,
  storyTitle: storyId,
  eventId: null,
  headline: id,
  change: "development",
  figure: null,
  standing: "uncorroborated",
  sources: [],
});
const moment = (storyId: string, ...items: FeedItem[]): FeedGroup => ({
  id: items[0]?.id ?? storyId,
  storyId,
  storyTitle: storyId,
  at: items[0]?.at ?? 0,
  items,
  corroborated: 1,
});

describe("feed pages", () => {
  it("joins a moment the page boundary cut, as one page would have grouped it", () => {
    const shown = [moment("st_a", item("u1", "st_a", 10 * HOUR))];
    const older = [
      moment("st_a", item("u2", "st_a", 8 * HOUR)),
      moment("st_b", item("u3", "st_b", 7 * HOUR)),
    ];
    const joined = joinFeedPages(shown, older);
    expect(joined.map((g) => g.items.map((i) => i.id))).toEqual([
      ["u1", "u2"],
      ["u3"],
    ]);
    expect(joined[0]?.corroborated).toBe(2);
  });

  it("keeps moments apart across the boundary when they are another story or hours apart", () => {
    const shown = [moment("st_a", item("u1", "st_a", 20 * HOUR))];
    expect(
      joinFeedPages(shown, [moment("st_a", item("u2", "st_a", 10 * HOUR))])
    ).toHaveLength(2);
    expect(
      joinFeedPages(shown, [moment("st_b", item("u3", "st_b", 19 * HOUR))])
    ).toHaveLength(2);
    expect(joinFeedPages([], shown)).toEqual(shown);
  });
});

const chip = (id: string) => ({ id, name: id, type: "person", image: null });

describe("a web of actors", () => {
  const edge = {
    id: "rel_a_b",
    subject: chip("a"),
    type: "allied_with",
    object: chip("b"),
    validFrom: null,
    validTo: null,
    standing: "established" as const,
    claimIds: [],
    disputedBy: [],
    proposed: false,
    basis: "claims" as const,
    factId: null,
    lastStated: null,
    past: false,
  };

  it("keeps only the faces a line touches", () => {
    expect(joinedOnly(["a", "b", "c"], [edge])).toEqual(["a", "b"]);
  });

  it("draws no tile when no line joins its faces", () => {
    const actors = (edges: (typeof edge)[]) => ({
      kind: "actors" as const,
      caption: "Key players",
      size: null,
      center: null,
      nodes: [chip("a"), chip("b")],
      edges,
    });
    expect(tilesOf([actors([])])).toEqual([]);
    expect(tilesOf([actors([edge])])).toHaveLength(1);
  });
});

describe("placeNames", () => {
  // design.md §7.3: a name goes on the first side of its face that covers nothing.
  it("moves a name that would cover another to a free side", () => {
    const positions = new Map([
      ["a", { x: 200, y: 200 }],
      ["b", { x: 240, y: 204 }],
    ]);
    const sides = placeNames(
      [
        { id: "a", name: "Maxim Reshetnikov", face: 36 },
        { id: "b", name: "Dinskaya oil depot", face: 36 },
      ],
      positions,
      800,
      600
    );
    expect(sides.get("a")).toBe("below");
    expect(sides.get("b")).toBe("above");
  });

  it("names the first face even where every side is taken, and leaves off a later one", () => {
    const crowd = [
      ["c", { x: 100, y: 100 }],
      ["n", { x: 100, y: 60 }],
      ["s", { x: 100, y: 140 }],
      ["e", { x: 140, y: 100 }],
      ["w", { x: 60, y: 100 }],
    ] as const;
    const positions = new Map<string, { x: number; y: number }>(crowd);
    const order = crowd.map(([id]) => ({
      id,
      name: "Some long name",
      face: 36,
    }));
    const sides = placeNames(order, positions, 800, 600);
    expect(sides.get("c")).toBe("below");
    expect(sides.size).toBeLessThan(crowd.length);
  });
});

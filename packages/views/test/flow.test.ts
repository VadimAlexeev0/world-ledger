import { describe, expect, it } from "vitest";

import { layoutFlow, placeFlow, spreadRows } from "../src/geometry/flow";
import type { FlowGroup, FlowMetrics } from "../src/geometry/flow";

// The flow (design.md §7.3): subjects left, objects right, a party once, its rows beside its
// neighbours, and each relation's name at the end of its line no other line shares.

const edge = (id: string, source: string, target: string) => ({
  id,
  source,
  target,
});

const at = (group: FlowGroup | undefined, id: string) =>
  group?.nodes.find((n) => n.id === id);

const METRICS: FlowMetrics = {
  measure: (text) => text.length * 7,
  face: 24,
  faceGap: 8,
  port: 2,
  nameMax: 160,
  nameMin: 72,
  partyHeight: 32,
  rowGap: 12,
  rowGapMax: 28,
  stub: 10,
  arrow: 6,
  curve: 40,
  gapMax: 240,
  groupGap: 32,
};

describe("the flow's layout", () => {
  it("gathers several owners on the one they own, their names beside them", () => {
    const owners = ["shell", "petronas", "petrochina", "mitsubishi", "kogas"];
    const [group, ...rest] = layoutFlow(
      ["lng", ...owners],
      owners.map((o) => edge(`r-${o}`, o, "lng"))
    );
    expect(rest).toEqual([]);
    expect(group?.columns).toBe(2);
    expect(owners.map((o) => at(group, o)?.column)).toEqual([0, 0, 0, 0, 0]);
    expect(at(group, "lng")).toMatchObject({ column: 1, row: 2 });
    expect(group?.lines.map((l) => l.label)).toEqual(
      owners.map(() => "source")
    );
  });

  it("lays separate groups apart, the larger first", () => {
    const groups = layoutFlow(
      ["gov", "coalition", "fighters", "forces", "nuzayli"],
      [
        edge("r1", "gov", "coalition"),
        edge("r2", "fighters", "forces"),
        edge("r3", "nuzayli", "forces"),
      ]
    );
    expect(groups.map((g) => g.lines.length)).toEqual([2, 1]);
    expect(at(groups[0], "forces")).toMatchObject({ column: 1, row: 0.5 });
  });

  it("puts a party that is subject and object in the middle, names at the unshared ends", () => {
    const [group] = layoutFlow(
      ["c", "a", "b", "d", "e"],
      [
        edge("ac", "a", "c"),
        edge("bc", "b", "c"),
        edge("cd", "c", "d"),
        edge("ce", "c", "e"),
      ]
    );
    expect(
      ["a", "b", "c", "d", "e"].map((id) => at(group, id)?.column)
    ).toEqual([0, 0, 1, 2, 2]);
    const label = (id: string) => group?.lines.find((l) => l.id === id)?.label;
    expect([label("ac"), label("cd")]).toEqual(["source", "target"]);
  });

  it("pulls a subject right, next to its object", () => {
    const [group] = layoutFlow(
      ["a", "b", "c", "x"],
      [edge("ab", "a", "b"), edge("bc", "b", "c"), edge("xc", "x", "c")]
    );
    expect(["a", "b", "c", "x"].map((id) => at(group, id)?.column)).toEqual([
      0, 1, 2, 1,
    ]);
  });

  it("draws relations both ways between two parties as one line", () => {
    const [group] = layoutFlow(
      ["a", "b"],
      [edge("ab", "a", "b"), edge("ba", "b", "a")]
    );
    expect(group?.lines).toHaveLength(1);
    expect(group?.lines[0]?.edges).toEqual([
      { id: "ab", reversed: false },
      { id: "ba", reversed: true },
    ]);
  });

  it("orders a column by its neighbours, so lines do not cross", () => {
    const groups = layoutFlow(
      ["x", "y", "a", "b", "hub"],
      [
        edge("ay", "a", "y"),
        edge("bx", "b", "x"),
        edge("xh", "x", "hub"),
        edge("yh", "y", "hub"),
      ]
    );
    const [joined] = groups;
    const rowOf = (id: string) => at(joined, id)?.row ?? -1;
    expect(rowOf("a") < rowOf("b")).toBe(rowOf("y") < rowOf("x"));
  });

  it("moves a party off the row of a line that passes its column", () => {
    // 9 Dec: "Saudi Arabia leads the coalition" ran from the first column to the third, straight
    // through Ansar Allah's face and name, its label on top of the name.
    const [group] = layoutFlow(
      ["sa", "aa", "sc"],
      [
        edge("war", "sa", "aa"),
        edge("leads", "sa", "sc"),
        edge("fights", "aa", "sc"),
      ]
    );
    const rowOf = (id: string) => at(group, id)?.row ?? -1;
    expect([
      at(group, "sa")?.column,
      at(group, "aa")?.column,
      at(group, "sc")?.column,
    ]).toEqual([0, 1, 2]);
    expect(rowOf("sa")).toBe(rowOf("sc"));
    expect(Math.abs(rowOf("aa") - rowOf("sa"))).toBeGreaterThanOrEqual(0.5);
    expect(Math.min(...(group?.nodes ?? []).map((n) => n.row))).toBe(0);
  });
});

describe("rows spread to their wishes", () => {
  it("keeps one apart and as near as can be", () => {
    expect(spreadRows([0, 0, 0])).toEqual([-1, 0, 1]);
    expect(spreadRows([0, 5])).toEqual([0, 5]);
    expect(spreadRows([2, 2])).toEqual([1.5, 2.5]);
  });
});

describe("the flow in pixels", () => {
  const groups = layoutFlow(
    ["gov", "coalition", "fighters", "forces", "nuzayli"],
    [
      edge("r1", "gov", "coalition"),
      edge("r2", "fighters", "forces"),
      edge("r3", "nuzayli", "forces"),
    ]
  );
  const names = new Map([
    ["gov", "Government of Yemen"],
    ["coalition", "Saudi-led Coalition"],
    ["fighters", "Pro-Government Local Fighters"],
    ["forces", "Yemeni Government Forces"],
    ["nuzayli", "Majed Abdullah al-Nuzayli"],
  ]);
  const labels = new Map([
    ["r1", "backs"],
    ["r2", "backs"],
    ["r3", "holds office in"],
  ]);

  it("sets groups side by side when the width holds them, within it", () => {
    const placed = placeFlow(groups, names, labels, 1200, METRICS);
    const y = (id: string) => placed?.parties.find((p) => p.id === id)?.y;
    expect(y("gov")).toBe(y("forces"));
    const parties = placed?.parties ?? [];
    expect(Math.min(...parties.map((p) => p.x))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...parties.map((p) => p.x + p.width))).toBeLessThanOrEqual(
      1200
    );
  });

  it("spreads rows into spare height, but not past a box's height", () => {
    const tall = placeFlow(groups, names, labels, 520, METRICS, 1000);
    const short = placeFlow(groups, names, labels, 520, METRICS);
    expect(tall?.height ?? 0).toBeGreaterThan(short?.height ?? 0);
    expect(tall?.height ?? 0).toBeLessThanOrEqual(800);
  });

  it("leaves a hub's gathered lines without heads", () => {
    const placed = placeFlow(groups, names, labels, 520, METRICS);
    const head = (id: string) =>
      placed?.lines.find((l) => l.line.id === id)?.head;
    expect([head("r1"), head("r2"), head("r3")]).toEqual([true, false, false]);
  });

  it("stacks them on a narrower tile", () => {
    const placed = placeFlow(groups, names, labels, 520, METRICS);
    const y = (id: string) => placed?.parties.find((p) => p.id === id)?.y ?? 0;
    expect(y("gov")).toBeGreaterThan(y("nuzayli"));
  });

  it("sets a subject against its line and an object after it", () => {
    const placed = placeFlow(groups, names, labels, 520, METRICS);
    const party = (id: string) => placed?.parties.find((p) => p.id === id);
    expect(party("fighters")?.faceLast).toBe(true);
    expect(party("forces")?.faceLast).toBe(false);
  });

  it("breaks a level line around a name at its middle", () => {
    // 9 Dec: the line passing a column ran straight through its "at war with".
    const threeWay = layoutFlow(
      ["sa", "aa", "sc"],
      [
        edge("war", "sa", "aa"),
        edge("leads", "sa", "sc"),
        edge("fights", "sc", "aa"),
      ]
    );
    const placed = placeFlow(
      threeWay,
      new Map([
        ["sa", "Saudi Arabia"],
        ["aa", "Ansar Allah"],
        ["sc", "Saudi-led coalition"],
      ]),
      new Map([
        ["war", "at war with"],
        ["leads", "leads"],
        ["fights", "at war with"],
      ]),
      900,
      METRICS
    );
    const middle = placed?.lines.filter((l) => l.align === "middle") ?? [];
    expect(middle.length).toBeGreaterThan(0);
    for (const line of middle) {
      expect(line.path.match(/M /gu)).toHaveLength(2);
    }
  });

  it("gives up where no relation's name fits between the columns", () => {
    expect(placeFlow(groups, names, labels, 260, METRICS)).toBeNull();
  });
});

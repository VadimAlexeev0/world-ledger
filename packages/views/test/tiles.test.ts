import { describe, expect, it } from "vitest";

import { fixtureReader } from "../fixtures/reader";
import type { TileSize } from "../src/contract";
import { holesIn, packTiles } from "../src/pack";
import { extentOf } from "../src/tiles";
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

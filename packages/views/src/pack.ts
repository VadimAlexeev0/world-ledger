import type { TileSize } from "./contract";
import { extentOf } from "./tiles";
import type { Tile } from "./views/blocks";

// The packer: tiles in, placements out, with no cell left empty (product.md §3.9).

export interface Placement {
  tile: Tile;
  size: TileSize;
  column: number;
  row: number;
  width: number;
  height: number;
}

interface Slot {
  tile: Tile;
  size: TileSize;
}

const NO_FILLERS: readonly Tile[] = [];

/** One packing run: a queue of tiles, spare fillers, and the placements made so far. */
class Packer {
  readonly placements: Placement[] = [];
  private readonly queue: Tile[];
  private readonly spare: Tile[];
  private readonly fillers: readonly Tile[];
  private readonly columns: number;
  private row = 0;
  private largeBands = 0;

  constructor(
    tiles: readonly Tile[],
    columns: number,
    fillers: readonly Tile[]
  ) {
    this.queue = [...tiles];
    this.spare = [...fillers];
    this.fillers = fillers;
    this.columns = columns;
  }

  run(): Placement[] {
    let tile = this.queue.shift();
    while (tile) {
      this.band(tile);
      tile = this.queue.shift();
    }
    return this.placements.toSorted(
      (a, b) => a.row - b.row || a.column - b.column
    );
  }

  private widthOf(size: TileSize): number {
    return extentOf(size, this.columns)[0];
  }

  private isStripSize(size: TileSize): boolean {
    return extentOf(size, this.columns)[1] === 1;
  }

  private place(slot: Slot, column: number, row: number) {
    const [width, height] = extentOf(slot.size, this.columns);
    this.placements.push({ ...slot, column, row, width, height });
  }

  // Starts the band a tile's preferred size calls for.
  private band(tile: Tile) {
    const [size = "M"] = tile.sizes;
    const [width, height] = extentOf(size, this.columns);
    if (width === this.columns) {
      this.place({ tile, size }, 0, this.row);
      this.row += height;
    } else if (height === 1) {
      this.queue.unshift(tile);
      if (this.fillStrip(0, this.columns, this.row, true) === 0) {
        // Nothing fits a strip: draw the tile at its widest one-row size rather than loop.
        this.queue.shift();
        this.place({ tile, size: "W" }, 0, this.row);
      }
      this.row += 1;
    } else {
      this.largeBand(tile, size, width);
    }
  }

  // The tile's first one-row size wider than `above` and at most `within` columns, or the widest.
  private stripSizeWithin(
    tile: Tile,
    above: number,
    within: number,
    widest = false
  ): TileSize | undefined {
    const sizes = tile.sizes.filter(
      (s) =>
        this.isStripSize(s) &&
        this.widthOf(s) > above &&
        this.widthOf(s) <= within
    );
    return widest
      ? sizes.toSorted((a, b) => this.widthOf(b) - this.widthOf(a))[0]
      : sizes[0];
  }

  // Takes tiles from `source` while their preferred size fits a strip with `left` columns.
  private take(source: Tile[], slots: Slot[], left: number): number {
    let room = left;
    let [next] = source;
    while (room > 0 && next) {
      const fits = this.stripSizeWithin(next, 0, room);
      // A tile whose preferred size is two rows tall starts its own band instead of shrinking.
      const [preferred] = next.sizes;
      if (!(fits && preferred && this.isStripSize(preferred))) {
        break;
      }
      source.shift();
      slots.push({ tile: next, size: fits });
      room -= this.widthOf(fits);
      [next] = source;
    }
    return room;
  }

  // A gap nothing else closes takes the first queued tile that fits it at a strip size, though it
  // would rather be two rows tall or come later: on 9 Dec a story's one date sat beside an empty
  // half-row while its map, and on another its coverage, waited below (design.md §6).
  private shrinkNext(slots: Slot[], left: number): number {
    if (left === 0) {
      return left;
    }
    const at = this.queue.findIndex((t) => this.stripSizeWithin(t, 0, left));
    const next = this.queue[at];
    const fits = next ? this.stripSizeWithin(next, 0, left) : undefined;
    if (!(next && fits)) {
      return left;
    }
    this.queue.splice(at, 1);
    slots.push({ tile: next, size: fits });
    return left - this.widthOf(fits);
  }

  // Grows tiles in the strip, last first, to close a gap of `left` columns.
  private grow(slots: Slot[], left: number): number {
    let room = left;
    for (const slot of slots.toReversed()) {
      const current = this.widthOf(slot.size);
      const grown = this.stripSizeWithin(
        slot.tile,
        current,
        current + room,
        true
      );
      if (grown && room > 0) {
        room -= this.widthOf(grown) - current;
        slot.size = grown;
      }
    }
    return room;
  }

  // Fills `width` columns of one row from the queue, growing what it took to close the gap, and
  // only then, if allowed, from the fillers. Returns how many tiles it placed.
  private fillStrip(
    column: number,
    width: number,
    row: number,
    useSpare: boolean
  ): number {
    const slots: Slot[] = [];
    let left = this.grow(slots, this.take(this.queue, slots, width));
    left = this.grow(slots, left);
    if (useSpare && left > 0) {
      left = this.grow(slots, this.take(this.spare, slots, left));
    }
    // Only a gap no filler closes takes a tile out of its place.
    this.grow(slots, this.shrinkNext(slots, left));
    let x = column;
    for (const slot of slots) {
      this.place(slot, x, row);
      x += this.widthOf(slot.size);
    }
    return slots.length;
  }

  // A large tile takes half of a two-row band; the tiles after it fill the other half.
  private largeBand(tile: Tile, size: TileSize, width: number) {
    const otherWidth = this.columns - width;
    const onLeft = this.largeBands % 2 === 0;
    this.largeBands += 1;
    const largeColumn = onLeft ? 0 : otherWidth;
    const otherColumn = onLeft ? width : 0;
    const [next] = this.queue;
    if (next?.sizes[0] === "L") {
      this.queue.shift();
      this.place({ tile, size }, largeColumn, this.row);
      this.place({ tile: next, size: "L" }, otherColumn, this.row);
      this.row += 2;
      return;
    }
    const wide = (["XL", "W"] as const).find((s) => tile.sizes.includes(s));
    // With nothing queued to sit beside it, a tile that can span the grid does.
    const nothingBeside = !this.queue.some((t) =>
      t.sizes.some((s) => this.isStripSize(s))
    );
    if (nothingBeside && wide) {
      this.spanGrid(tile, wide);
      return;
    }
    const before = this.placements.length;
    const firstRow = this.fillStrip(otherColumn, otherWidth, this.row, true);
    const secondRow = this.fillStrip(
      otherColumn,
      otherWidth,
      this.row + 1,
      false
    );
    if (secondRow > 0) {
      this.place({ tile, size }, largeColumn, this.row);
      this.row += 2;
      return;
    }
    // One row beside it: a lone companion grows to match, or the large tile becomes a strip,
    // or it spans the grid and its companions go back to the queue, or a filler takes the row.
    const companion = this.placements.at(-1);
    if (firstRow === 1 && companion?.tile.sizes.includes("L")) {
      companion.size = "L";
      [companion.width, companion.height] = extentOf("L", this.columns);
    } else if (firstRow > 0 && tile.sizes.includes("M")) {
      this.place({ tile, size: "M" }, largeColumn, this.row);
      this.row += 1;
      return;
    } else if (wide) {
      const returned = this.placements.splice(before).map((p) => p.tile);
      this.queue.unshift(...returned.filter((t) => !this.fillers.includes(t)));
      this.spare.unshift(...returned.filter((t) => this.fillers.includes(t)));
      this.spanGrid(tile, wide);
      return;
    } else {
      this.fillStrip(otherColumn, otherWidth, this.row + 1, true);
    }
    this.place({ tile, size }, largeColumn, this.row);
    this.row += 2;
  }

  private spanGrid(tile: Tile, size: TileSize) {
    this.place({ tile, size }, 0, this.row);
    this.row += extentOf(size, this.columns)[1];
  }
}

/**
 * Packs tiles into bands that leave no holes: a full-width tile is a band of its own; a large
 * tile takes half of a two-row band and the tiles after it fill the other half; everything else
 * fills one-row strips. A strip that runs short grows its tiles or takes a filler.
 */
export const packTiles = (
  tiles: readonly Tile[],
  columns: number,
  fillers: readonly Tile[] = NO_FILLERS
): Placement[] => new Packer(tiles, columns, fillers).run();

/** Cells the placements leave empty, as "row:column"; a good packing has none. */
export const holesIn = (
  placements: readonly Placement[],
  columns: number
): string[] => {
  const rows = Math.max(0, ...placements.map((p) => p.row + p.height));
  const covered = new Set<string>();
  for (const p of placements) {
    for (let r = p.row; r < p.row + p.height; r += 1) {
      for (let c = p.column; c < p.column + p.width; c += 1) {
        covered.add(`${r}:${c}`);
      }
    }
  }
  const holes: string[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < columns; c += 1) {
      if (!covered.has(`${r}:${c}`)) {
        holes.push(`${r}:${c}`);
      }
    }
  }
  return holes;
};

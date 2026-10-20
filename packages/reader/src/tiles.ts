import type { TileSize } from "./contract";
import type { BlockView, ClaimView, QuoteView, SourceChip } from "./views";

// A story's glance is a grid of tiles in a few fixed sizes, like widgets on a home screen. Each
// tile kind lists the sizes it can be drawn at, preferred first; the packer fits them into bands
// that fill the grid with no holes. The same packing serves a 4-column desktop grid and a
// 2-column phone grid.

export type TileContent =
  | { kind: "figure"; label: string; claim: ClaimView }
  | Extract<BlockView, { kind: "figures_over_time" }>
  | Extract<BlockView, { kind: "timeline" }>
  | Extract<BlockView, { kind: "whats_next" }>
  | {
      kind: "dispute";
      caption: string;
      question: string;
      accounts: { party: string; claim: ClaimView }[];
    }
  | { kind: "quote"; caption: string; quote: QuoteView }
  | Extract<BlockView, { kind: "map" }>
  | Extract<BlockView, { kind: "actors" }>
  | {
      kind: "coverage";
      outlets: { source: SourceChip; documents: number; claims: number }[];
      silentBlocs: string[];
    };

export type TileKind = TileContent["kind"];

export interface Tile {
  id: string;
  // The story block it draws, opened in full from the tile; -1 for a tile made outside a story.
  block: number;
  // Allowed sizes, preferred first.
  sizes: readonly TileSize[];
  content: TileContent;
}

export interface Placement {
  tile: Tile;
  size: TileSize;
  column: number;
  row: number;
  width: number;
  height: number;
}

const MAX_FIGURES = 4;
const MAX_QUOTES = 2;
const BUSY_SERIES_POINTS = 6;
const BUSY_MAP_PLACES = 4;
const BUSY_NETWORK_NODES = 9;

/** Columns and rows a size covers on a grid of `columns`. */
export const extentOf = (size: TileSize, columns: number): [number, number] => {
  const half = Math.min(2, columns);
  switch (size) {
    case "S": {
      return [1, 1];
    }
    case "M": {
      return [half, 1];
    }
    case "L": {
      return [half, 2];
    }
    case "W": {
      return [columns, 1];
    }
    default: {
      return [columns, 2];
    }
  }
};

// The editor's size, when it gave one the kind allows, goes first.
const preferring = (
  sizes: readonly TileSize[],
  chosen: TileSize | null
): readonly TileSize[] =>
  chosen && sizes.includes(chosen)
    ? [chosen, ...sizes.filter((s) => s !== chosen)]
    : sizes;

const blockTiles = (block: BlockView, index: number): Omit<Tile, "block">[] => {
  const id = `${block.kind}-${index}`;
  switch (block.kind) {
    case "key_figures": {
      return block.items.slice(0, MAX_FIGURES).map((item, i) => ({
        id: `${id}-${i}`,
        // Medium adds the sentence the figure comes from.
        sizes: ["S", "M"],
        content: { kind: "figure", label: item.label, claim: item.claim },
      }));
    }
    case "figures_over_time": {
      const points = block.series.reduce((n, s) => n + s.points.length, 0);
      const sizes: TileSize[] =
        points >= BUSY_SERIES_POINTS ? ["L", "M", "W"] : ["M", "L", "W"];
      return [{ id, sizes: preferring(sizes, block.size), content: block }];
    }
    case "timeline": {
      return [
        { id, sizes: preferring(["W", "L"], block.size), content: block },
      ];
    }
    case "whats_next": {
      const sizes: TileSize[] =
        block.items.length > 1 ? ["M", "S"] : ["S", "M"];
      return [{ id, sizes: preferring(sizes, block.size), content: block }];
    }
    case "rival_accounts": {
      return block.disputes.map((dispute, i) => ({
        id: `${id}-${i}`,
        sizes: preferring(["M", "W", "L"], block.size),
        content: {
          kind: "dispute",
          caption: block.caption,
          question: dispute.question,
          accounts: dispute.accounts,
        },
      }));
    }
    case "quotes": {
      return block.quotes.slice(0, MAX_QUOTES).map((quote, i) => ({
        id: `${id}-${i}`,
        sizes: preferring(["M", "L", "W"], block.size),
        content: { kind: "quote", caption: block.caption, quote },
      }));
    }
    case "map": {
      const sizes: TileSize[] =
        block.places.length >= BUSY_MAP_PLACES ? ["L", "M"] : ["M", "L"];
      return [{ id, sizes: preferring(sizes, block.size), content: block }];
    }
    case "actors": {
      const sizes: TileSize[] =
        block.nodes.length >= BUSY_NETWORK_NODES ? ["XL", "L"] : ["L", "XL"];
      return [{ id, sizes: preferring(sizes, block.size), content: block }];
    }
    case "sources": {
      return [
        {
          id,
          sizes: ["S", "M", "W"],
          content: {
            kind: "coverage",
            outlets: block.outlets,
            silentBlocs: block.silentBlocs,
          },
        },
      ];
    }
    default: {
      // Facts and analysis are prose: they belong to the reading column, not the grid.
      return [];
    }
  }
};

/** The glance tiles for a story's blocks, in the editor's order. */
export const tilesOf = (blocks: readonly BlockView[]): Tile[] =>
  blocks.flatMap((b, i) => blockTiles(b, i).map((t) => ({ ...t, block: i })));

// A card's picture should read at a glance: pictures first, a headline figure next, text last.
const COVER_KINDS: readonly TileKind[] = [
  "map",
  "actors",
  "figures_over_time",
  "figure",
  "timeline",
  "whats_next",
];

/** The tile that stands for a story on its card. */
export const coverOf = (tiles: readonly Tile[]): Tile | null => {
  for (const kind of COVER_KINDS) {
    const found = tiles.find((t) => t.content.kind === kind);
    if (found) {
      return found;
    }
  }
  return tiles[0] ?? null;
};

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
      this.grow(slots, this.take(this.spare, slots, left));
    }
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

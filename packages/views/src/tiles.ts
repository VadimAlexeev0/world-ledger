import type { TileSize } from "./contract";
import type { BlockView, Tile, TileContent, TileKind } from "./views/blocks";

export type { Tile, TileContent, TileKind } from "./views/blocks";

// A page's glance is a grid of tiles in a few fixed sizes, like widgets on a home screen. Each
// tile kind lists the sizes it can be drawn at, preferred first; the packer (pack.ts) fits them
// into bands that fill the grid with no holes. The same packing serves a 4-column desktop grid and
// a 2-column phone grid.

const MAX_FIGURES = 4;
const MAX_QUOTES = 2;
export const MIN_TIMELINE_STEPS = 3;
const BUSY_SERIES_POINTS = 6;
const BUSY_MAP_PLACES = 4;
const BUSY_NETWORK_NODES = 9;
const BUSY_NEWS = 3;
// More stories than a wide arc tile's four rows (tiles/arc.tsx).
const BUSY_ARC_STORIES = 5;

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
): TileSize[] =>
  chosen && sizes.includes(chosen)
    ? [chosen, ...sizes.filter((s) => s !== chosen)]
    : [...sizes];

const whole = (
  id: string,
  sizes: TileSize[],
  content: TileContent
): Omit<Tile, "block">[] => [{ id, sizes, content }];

// A few faces in a line fill one wide row: across two full rows three of them sat in an empty
// band (9 Dec, a story's derived web of Trump, the United States and Saudi Arabia). The wide row
// goes first, since on a phone a tall tile is two full rows too (9 Dec, the Ukraine losses page).
const SMALL_NETWORK_NODES = 4;

const networkSizes = (nodes: number): TileSize[] => {
  if (nodes >= BUSY_NETWORK_NODES) {
    return ["XL", "L"];
  }
  return nodes <= SMALL_NETWORK_NODES ? ["W", "L"] : ["L", "XL"];
};

const actorTiles = (
  id: string,
  block: Extract<BlockView, { kind: "actors" }>
): Omit<Tile, "block">[] => {
  // An edition written before the editor was held to it may name parties with no line between
  // them: such a web says nothing, so it draws no tile.
  if (block.edges.length === 0) {
    return [];
  }
  return whole(
    id,
    preferring(networkSizes(block.nodes.length), block.size),
    block
  );
};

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
      return whole(id, preferring(sizes, block.size), block);
    }
    case "timeline": {
      // Fewer than three steps tell no sequence worth a picture: on 9 Dec 53 of 55 stories opened
      // on a timeline, most of two dates. Their events are told in the page's prose (design.md §6).
      if (block.entries.length < MIN_TIMELINE_STEPS) {
        return [];
      }
      return whole(id, preferring(["W", "L"], block.size), block);
    }
    case "whats_next": {
      // One date is the small layout's whole content: drawn wider, it is an empty card, so the
      // packer widens it only to close a row.
      if (block.items.length === 1) {
        return whole(id, ["S", "M"], block);
      }
      return whole(id, preferring(["M", "S"], block.size), block);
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
      return whole(id, preferring(sizes, block.size), block);
    }
    case "actors": {
      return actorTiles(id, block);
    }
    case "sources": {
      return whole(id, ["S", "M", "W"], {
        kind: "coverage",
        outlets: block.outlets,
        silentBlocs: block.silentBlocs,
      });
    }
    case "arc": {
      const sizes: TileSize[] =
        block.stories.length >= BUSY_ARC_STORIES ? ["XL", "W"] : ["W", "XL"];
      return whole(id, preferring(sizes, block.size), block);
    }
    case "news": {
      const sizes: TileSize[] =
        block.stories.length > BUSY_NEWS ? ["L", "M", "W"] : ["M", "W", "L"];
      return block.stories.length > 0 ? whole(id, sizes, block) : [];
    }
    case "record": {
      return whole(id, ["M", "W"], block);
    }
    default: {
      // Facts and analysis are prose: they belong to the reading column, not the grid.
      return [];
    }
  }
};

/** The glance tiles for a page's blocks, in the editor's order. */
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

// A figure is a story's own news only when its standfirst states it, and a timeline only when it
// has a sequence to show: one event is a line the card's own headline already gives (design.md §6).
const standsFor = (tile: Tile, lead: ReadonlySet<string>): boolean => {
  const { content } = tile;
  if (content.kind === "figure") {
    return lead.has(content.claim.id);
  }
  if (content.kind === "timeline") {
    return content.entries.length >= MIN_TIMELINE_STEPS;
  }
  return true;
};

/** The tile that stands for a story on its card; `lead` holds the claims its standfirst cites. */
export const coverOf = (
  all: readonly Tile[],
  lead: ReadonlySet<string>,
  // Whether a tile of another kind may stand in when no picture does.
  anyKind = true
): Tile | null => {
  const tiles = all.filter((t) => standsFor(t, lead));
  for (const kind of COVER_KINDS) {
    const found = tiles.find((t) => t.content.kind === kind);
    if (found) {
      return found;
    }
  }
  return anyKind ? (tiles[0] ?? null) : null;
};

// A web of faces needs room: in a card's short picture its names run into each other.
const CROWDED_SMALL: ReadonlySet<TileKind> = new Set<TileKind>(["actors"]);

/** The tile a card shows small (design.md §5.1, 10rem): the cover, unless it needs room. */
export const smallCoverOf = (
  tiles: readonly Tile[],
  lead: ReadonlySet<string>,
  anyKind = true
): Tile | null =>
  coverOf(
    tiles.filter((t) => !CROWDED_SMALL.has(t.content.kind)),
    lead,
    anyKind
  );

/** A tile's name, for the button that opens it and the sheet it opens. */
export const tileLabel = (tile: Tile): string => {
  const { content } = tile;
  switch (content.kind) {
    case "figure": {
      return content.label;
    }
    case "dispute": {
      return content.question;
    }
    case "coverage": {
      return "Who’s reporting";
    }
    default: {
      return content.caption;
    }
  }
};

import type { TileSize } from "@world-ledger/reader/contract";
import { packTiles } from "@world-ledger/reader/tiles";
import type { Tile } from "@world-ledger/reader/tiles";
import { cn } from "@world-ledger/ui/lib/utils";
import { useMemo } from "react";
import type { CSSProperties } from "react";

import { TileFrame } from "./frame";
import type { TileAction } from "./frame";
import { MapTile } from "./map";
import { NetworkTile } from "./network";
import { SeriesTile } from "./series";
import {
  CoverageTile,
  DisputeTile,
  FigureTile,
  NextTile,
  QuoteTile,
} from "./text-tiles";
import { TimelineTile } from "./timeline";

const NO_TILES: readonly Tile[] = [];

const labelOf = (tile: Tile): string => {
  const { content } = tile;
  switch (content.kind) {
    case "figure": {
      return content.label;
    }
    case "dispute": {
      return content.question;
    }
    case "coverage": {
      return "Who's reporting";
    }
    default: {
      return content.caption;
    }
  }
};

/** A tile's content drawn at one size. */
export const TileContentView = ({
  tile,
  size,
  still,
}: {
  tile: Tile;
  size: TileSize;
  still?: boolean;
}) => {
  const { content } = tile;
  switch (content.kind) {
    case "figure": {
      return <FigureTile content={content} size={size} still={still} />;
    }
    case "figures_over_time": {
      return <SeriesTile content={content} size={size} still={still} />;
    }
    case "timeline": {
      return <TimelineTile content={content} size={size} still={still} />;
    }
    case "whats_next": {
      return <NextTile content={content} size={size} still={still} />;
    }
    case "dispute": {
      return <DisputeTile content={content} size={size} still={still} />;
    }
    case "quote": {
      return <QuoteTile content={content} size={size} still={still} />;
    }
    case "map": {
      return <MapTile content={content} size={size} still={still} />;
    }
    case "actors": {
      return <NetworkTile content={content} size={size} still={still} />;
    }
    default: {
      return <CoverageTile content={content} size={size} still={still} />;
    }
  }
};

/** A tile as a still picture at a fixed size, as on a story's card. */
export const StillTile = ({
  tile,
  size,
  action,
  className,
}: {
  tile: Tile;
  size: TileSize;
  // The notch to show when an enclosing link makes the tile pressable.
  action?: TileAction;
  className?: string;
}) => (
  <TileFrame label={labelOf(tile)} action={action} className={className}>
    <TileContentView tile={tile} size={size} still />
  </TileFrame>
);

/**
 * The glance: a story's tiles packed into a grid of fixed rows, so every size lands whole and
 * no cell is left empty.
 */
export const GlanceGrid = ({
  tiles,
  fillers = NO_TILES,
  columns = 4,
  onOpen,
  className,
}: {
  tiles: readonly Tile[];
  fillers?: readonly Tile[];
  columns?: number;
  onOpen?: (tile: Tile) => void;
  className?: string;
}) => {
  const placements = useMemo(
    () => packTiles(tiles, columns, fillers),
    [tiles, columns, fillers]
  );
  return (
    <div
      className={cn("grid auto-rows-[15rem] gap-4", className)}
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {placements.map((p) => {
        const style: CSSProperties = {
          gridColumn: `${p.column + 1} / span ${p.width}`,
          gridRow: `${p.row + 1} / span ${p.height}`,
        };
        return (
          <TileFrame
            key={p.tile.id}
            label={labelOf(p.tile)}
            style={style}
            onOpen={onOpen ? () => onOpen(p.tile) : undefined}
          >
            <TileContentView tile={p.tile} size={p.size} />
          </TileFrame>
        );
      })}
    </div>
  );
};

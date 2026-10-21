import type { TileSize } from "@world-ledger/reader/contract";
import { packTiles } from "@world-ledger/reader/pack";
import { tileLabel } from "@world-ledger/reader/tiles";
import type { Tile } from "@world-ledger/reader/views/blocks";
import { cn } from "@world-ledger/ui/lib/utils";
import { useMemo } from "react";
import type { CSSProperties } from "react";

import { useColumns } from "../data/columns";
import { SkeletonTile } from "../states";
import { ArcTile } from "./arc";
import { CoverageTile } from "./coverage";
import { DisputeTile } from "./dispute";
import { FigureTile } from "./figure";
import { TileFrame } from "./frame";
import type { TileAction } from "./frame";
import { MapTile } from "./map";
import { NetworkTile } from "./network";
import { NewsTile } from "./news";
import { NextTile } from "./next";
import { QuoteTile } from "./quote";
import { RecordTile } from "./record";
import { SeriesTile } from "./series";
import { TimelineTile } from "./timeline";

const NO_TILES: readonly Tile[] = [];

/** A tile's content drawn at one size. */
export const TileContentView = ({
  tile,
  size,
  still,
  compact,
}: {
  tile: Tile;
  size: TileSize;
  still?: boolean;
  compact?: boolean;
}) => {
  const { content } = tile;
  const at = { size, still, compact };
  switch (content.kind) {
    case "figure": {
      return <FigureTile content={content} {...at} />;
    }
    case "figures_over_time": {
      return <SeriesTile content={content} {...at} />;
    }
    case "timeline": {
      return <TimelineTile content={content} {...at} />;
    }
    case "whats_next": {
      return <NextTile content={content} {...at} />;
    }
    case "dispute": {
      return <DisputeTile content={content} {...at} />;
    }
    case "quote": {
      return <QuoteTile content={content} {...at} />;
    }
    case "map": {
      return <MapTile content={content} {...at} />;
    }
    case "actors": {
      return <NetworkTile content={content} {...at} />;
    }
    case "arc": {
      return <ArcTile content={content} {...at} />;
    }
    case "news": {
      return <NewsTile content={content} {...at} />;
    }
    case "record": {
      return <RecordTile content={content} {...at} />;
    }
    default: {
      return <CoverageTile content={content} {...at} />;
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
  // The press mark to show when an enclosing link makes the tile pressable.
  action?: TileAction;
  className?: string;
}) => (
  <TileFrame label={tileLabel(tile)} action={action} className={className}>
    <TileContentView tile={tile} size={size} still />
  </TileFrame>
);

/**
 * The glance: a page's tiles packed into a grid of fixed rows, four columns from tablet width and
 * two on a phone, so every size lands whole and no cell is left empty.
 */
export const GlanceGrid = ({
  tiles,
  fillers = NO_TILES,
  onOpen,
  className,
}: {
  tiles: readonly Tile[];
  fillers?: readonly Tile[];
  onOpen?: (tile: Tile) => void;
  className?: string;
}) => {
  const columns = useColumns();
  const placements = useMemo(
    () => packTiles(tiles, columns, fillers),
    [tiles, columns, fillers]
  );
  return (
    <div className={cn("rd-glance-frame", className)}>
      <div
        className="rd-glance"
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
              label={tileLabel(p.tile)}
              style={style}
              onOpen={onOpen ? () => onOpen(p.tile) : undefined}
            >
              <TileContentView
                tile={p.tile}
                size={p.size}
                compact={columns === 2}
              />
            </TileFrame>
          );
        })}
      </div>
    </div>
  );
};

/** The glance still to come: flat tiles in a typical packing. */
export const GlanceSkeleton = ({ className }: { className?: string }) => (
  <div className={cn("rd-glance-frame", className)}>
    <div className="rd-glance tablet:grid-cols-4 grid-cols-2">
      <SkeletonTile className="col-span-2 row-span-2" />
      <SkeletonTile className="col-span-2" />
      <SkeletonTile />
      <SkeletonTile />
    </div>
  </div>
);

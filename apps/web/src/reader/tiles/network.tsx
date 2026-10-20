import { layoutGraph } from "@world-ledger/reader/geometry/graph";
import type { GraphInsets } from "@world-ledger/reader/geometry/graph";
import type { TileContent } from "@world-ledger/reader/tiles";
import type { EntityChip, RelationView } from "@world-ledger/reader/views";
import { cn } from "@world-ledger/ui/lib/utils";
import { useId, useMemo, useState } from "react";
import type { CSSProperties } from "react";

import { Avatar } from "../avatar";
import { relationName } from "../format";
import { RefLink } from "../peek";
import { TileTitle } from "./frame";
import type { TileProps } from "./frame";
import { useSize } from "./use-size";

type Content = Extract<TileContent, { kind: "actors" }>;

const LABEL_HALO =
  "[text-shadow:0_0_4px_var(--rd-tile),0_0_2px_var(--rd-tile),0_0_1px_var(--rd-tile)]";

// A lit edge is solid; while something is in focus, the rest step back.
const edgeOpacity = (focused: boolean, lit: boolean): number => {
  if (lit) {
    return 1;
  }
  return focused ? 0.18 : 0.45;
};

interface Point {
  x: number;
  y: number;
}

// An edge stops short of the avatars at both ends, so an arrowhead sits clear of the face.
const trimmed = (from: Point, to: Point, gap: number): [Point, Point] => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  return [
    { x: from.x + ux * gap, y: from.y + uy * gap },
    { x: to.x - ux * gap, y: to.y - uy * gap },
  ];
};

const NodeFace = ({
  node,
  avatar,
  center,
}: {
  node: EntityChip;
  avatar: number;
  center: boolean;
}) => (
  <>
    <Avatar
      name={node.name}
      image={node.image}
      size={center ? Math.round(avatar * 1.25) : avatar}
      className={cn(
        center &&
          "ring-rd-accent ring-2 ring-offset-2 ring-offset-[var(--rd-tile)]"
      )}
    />
    <span
      className={cn(
        "rd-footnote text-rd-ink mt-1 line-clamp-2 max-w-[8.5rem] text-center font-semibold",
        LABEL_HALO
      )}
    >
      {node.name}
    </span>
  </>
);

/**
 * Who stands where: entities as faces, relations as lines. Pointing at an entity brings its
 * relations forward and names them; everything else steps back.
 */
export const Network = ({
  nodes,
  edges,
  center,
  avatar = 36,
  still = false,
  labelled = false,
  insets,
  onSelect,
  className,
}: {
  nodes: readonly EntityChip[];
  edges: readonly RelationView[];
  center?: string;
  avatar?: number;
  still?: boolean;
  // Name every relation at once, as in a sheet with room for it.
  labelled?: boolean;
  insets?: GraphInsets;
  onSelect?: (id: string) => void;
  className?: string;
}) => {
  const [ref, { width, height }] = useSize<HTMLDivElement>();
  const [focus, setFocus] = useState<string | null>(null);
  const arrow = useId();
  const positions = useMemo(
    () =>
      width > 0 && height > 0
        ? layoutGraph(
            nodes.map((n) => n.id),
            edges.map((e) => ({ source: e.subject.id, target: e.object.id })),
            width,
            height,
            center,
            insets
          )
        : null,
    [nodes, edges, width, height, center, insets]
  );
  const touches = (e: RelationView) =>
    focus !== null && (e.subject.id === focus || e.object.id === focus);
  const neighbours = useMemo(() => {
    const set = new Set<string>();
    for (const e of edges) {
      if (e.subject.id === focus) {
        set.add(e.object.id);
      }
      if (e.object.id === focus) {
        set.add(e.subject.id);
      }
    }
    return set;
  }, [edges, focus]);
  const gap = avatar / 2 + 6;

  return (
    <div ref={ref} className={cn("absolute inset-0", className)}>
      {positions && (
        <>
          <svg
            width={width}
            height={height}
            className="absolute inset-0"
            aria-hidden="true"
          >
            <defs>
              <marker
                id={arrow}
                viewBox="0 0 8 8"
                refX="7"
                refY="4"
                markerWidth="7"
                markerHeight="7"
                orient="auto"
              >
                <path d="M0 0.5 L7.5 4 L0 7.5 Z" fill="var(--rd-accent)" />
              </marker>
            </defs>
            {edges.map((e) => {
              const a = positions.get(e.subject.id);
              const b = positions.get(e.object.id);
              if (!(a && b)) {
                return null;
              }
              const [from, to] = trimmed(a, b, gap);
              const lit = touches(e);
              return (
                <line
                  key={e.id}
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                  stroke={lit ? "var(--rd-accent)" : "var(--rd-ink-3)"}
                  strokeOpacity={edgeOpacity(focus !== null, lit)}
                  strokeWidth={lit ? 1.75 : 1.25}
                  strokeDasharray={
                    e.standing === "disputed" ? "4 3" : undefined
                  }
                  markerEnd={lit ? `url(#${arrow})` : undefined}
                />
              );
            })}
          </svg>
          {edges.map((e) => {
            const a = positions.get(e.subject.id);
            const b = positions.get(e.object.id);
            if (!(a && b && (labelled || touches(e)))) {
              return null;
            }
            return (
              <span
                key={`label-${e.id}`}
                className={cn(
                  "rd-glass rd-footnote pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full px-2 py-0.5 whitespace-nowrap shadow-[0_0_0_0.5px_var(--rd-hair-2)]",
                  touches(e) ? "text-rd-ink z-20" : "text-rd-ink-2 z-10"
                )}
                style={{ left: (a.x + b.x) / 2, top: (a.y + b.y) / 2 }}
              >
                {relationName(e.type)}
                {e.standing === "disputed" && (
                  <span className="text-st-disputed-text"> · disputed</span>
                )}
              </span>
            );
          })}
          {nodes.map((node) => {
            const p = positions.get(node.id);
            if (!p) {
              return null;
            }
            const dim =
              focus !== null && focus !== node.id && !neighbours.has(node.id);
            const isCenter = node.id === center;
            const faceSize = isCenter ? Math.round(avatar * 1.25) : avatar;
            // The avatar's centre sits on the layout point; the name hangs below it.
            const style: CSSProperties = { left: p.x, top: p.y - faceSize / 2 };
            const face = (
              <NodeFace node={node} avatar={avatar} center={isCenter} />
            );
            const place = cn(
              "absolute flex -translate-x-1/2 flex-col items-center transition-opacity duration-150",
              dim && "opacity-30"
            );
            if (still) {
              return (
                <div key={node.id} className={place} style={style}>
                  {face}
                </div>
              );
            }
            const hover = {
              onPointerEnter: () => setFocus(node.id),
              onPointerLeave: () => setFocus(null),
              onFocus: () => setFocus(node.id),
              onBlur: () => setFocus(null),
            };
            return onSelect ? (
              <button
                key={node.id}
                type="button"
                {...hover}
                onClick={() => onSelect(node.id)}
                className={cn(place, "rd-focus z-30 rounded-lg")}
                style={style}
              >
                {face}
              </button>
            ) : (
              <span
                key={node.id}
                {...hover}
                className={cn(place, "z-30")}
                style={style}
              >
                <RefLink
                  target={{ type: "entity", id: node.id }}
                  plain
                  className="flex flex-col items-center rounded-lg"
                >
                  {face}
                </RefLink>
              </span>
            );
          })}
        </>
      )}
    </div>
  );
};

export const NetworkTile = ({ content, size, still }: TileProps<Content>) => (
  <div className="relative h-full">
    <Network
      nodes={content.nodes}
      edges={content.edges}
      still={still}
      avatar={size === "XL" ? 40 : 34}
      insets={{ top: 64, right: 72, bottom: 40, left: 72 }}
    />
    <TileTitle className="absolute top-4 left-5">{content.caption}</TileTitle>
  </div>
);

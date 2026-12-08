import { cn } from "@world-ledger/ui/lib/utils";
import {
  fitGraph,
  layoutGraph,
  placeNames,
} from "@world-ledger/views/geometry/graph";
import type {
  GraphInsets,
  NameSide,
  Point,
} from "@world-ledger/views/geometry/graph";
import type { EntityChip, RelationView } from "@world-ledger/views/views/base";
import { useMemo, useState } from "react";
import type { CSSProperties } from "react";

import { RefLink } from "../peek/ref-link";
import { EdgeLabel, Edges, NodeFace, faceSize } from "./network-scene";
import { useSize } from "./use-size";

const FACE_GAP = 6;

/**
 * The graph explorer's web (design.md §7.3): entities as faces, relations as lines, where it is
 * explored by recentring; tiles and sheets draw the flow instead (flow.tsx). Pointing at an entity brings its
 * relations forward and names them; everything else steps back. A focused relation (from the graph
 * explorer) is lit the same way.
 */
export const Network = ({
  nodes,
  edges,
  center,
  avatar = 36,
  still = false,
  labelled = false,
  focusRelation = null,
  insets,
  settled,
  onSelect,
  className,
}: {
  nodes: readonly EntityChip[];
  edges: readonly RelationView[];
  center?: string | null;
  avatar?: number;
  still?: boolean;
  // Name every relation at once, as in a sheet with room for it.
  labelled?: boolean;
  focusRelation?: string | null;
  insets?: GraphInsets;
  // Positions the server settled (the graph explorer's), to fit rather than work out here.
  settled?: Readonly<Record<string, Point>>;
  onSelect?: (id: string) => void;
  className?: string;
}) => {
  const [ref, { width, height }] = useSize<HTMLDivElement>();
  const [focus, setFocus] = useState<string | null>(null);
  const positions = useMemo(() => {
    if (!(width > 0 && height > 0)) {
      return null;
    }
    const ids = nodes.map((n) => n.id);
    return settled
      ? fitGraph(new Map(Object.entries(settled)), ids, width, height, insets)
      : layoutGraph(
          ids,
          edges.map((e) => ({ source: e.subject.id, target: e.object.id })),
          width,
          height,
          center ?? undefined,
          insets
        );
  }, [nodes, edges, width, height, center, insets, settled]);
  const lit = (e: RelationView) =>
    focus === null
      ? e.id === focusRelation
      : e.subject.id === focus || e.object.id === focus;
  const litNodes = useMemo(() => {
    const set = new Set<string>();
    for (const e of edges) {
      const on =
        focus === null
          ? e.id === focusRelation
          : e.subject.id === focus || e.object.id === focus;
      if (on) {
        set.add(e.subject.id);
        set.add(e.object.id);
      }
    }
    return set;
  }, [edges, focus, focusRelation]);
  const focused = focus !== null || focusRelation !== null;
  // Names go down in order of importance, the centre's first, then the best connected; one that
  // would cover another waits until its face or a neighbour is pointed at (design.md §7.3).
  const sides = useMemo(() => {
    if (!positions) {
      return new Map<string, NameSide>();
    }
    const degree = new Map<string, number>();
    for (const e of edges) {
      degree.set(e.subject.id, (degree.get(e.subject.id) ?? 0) + 1);
      degree.set(e.object.id, (degree.get(e.object.id) ?? 0) + 1);
    }
    const weight = (id: string) =>
      id === center ? Number.POSITIVE_INFINITY : (degree.get(id) ?? 0);
    const order = nodes
      .map((n) => ({
        id: n.id,
        name: n.name,
        face: faceSize(avatar, n.id === center),
      }))
      .toSorted((a, b) => weight(b.id) - weight(a.id));
    return placeNames(order, positions, width, height);
  }, [nodes, edges, center, avatar, positions, width, height]);

  return (
    <div ref={ref} className={cn("absolute inset-0", className)}>
      {positions && (
        <>
          <Edges
            edges={edges}
            positions={positions}
            width={width}
            height={height}
            gap={avatar / 2 + FACE_GAP}
            focused={focused}
            lit={lit}
          />
          {edges.map((e) => {
            const a = positions.get(e.subject.id);
            const b = positions.get(e.object.id);
            return a && b && (labelled || lit(e)) ? (
              <EdgeLabel
                key={`label-${e.id}`}
                edge={e}
                at={{ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }}
                lit={lit(e)}
                still={still}
              />
            ) : null;
          })}
          {nodes.map((node) => {
            const p = positions.get(node.id);
            if (!p) {
              return null;
            }
            const isCenter = node.id === center;
            const dim = focused && node.id !== focus && !litNodes.has(node.id);
            // The face's centre sits on the layout point; the name hangs below it.
            const style: CSSProperties = {
              left: p.x,
              top: p.y - faceSize(avatar, isCenter) / 2,
            };
            const face = (
              <NodeFace
                node={node}
                avatar={avatar}
                center={isCenter}
                dim={dim}
                side={
                  sides.get(node.id) ??
                  (node.id === focus || litNodes.has(node.id) ? "below" : null)
                }
              />
            );
            const place =
              "absolute flex -translate-x-1/2 flex-col items-center";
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
                {/* Named by its visible label, so speech and sight agree. */}
                <span className="sr-only">Centre the graph on </span>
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

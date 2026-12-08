import { cn } from "@world-ledger/ui/lib/utils";
import { pastNote, relationName } from "@world-ledger/views/format";
import { edgeOpacity, trimEdge } from "@world-ledger/views/geometry/graph";
import type { NameSide, Point } from "@world-ledger/views/geometry/graph";
import type { EntityChip, RelationView } from "@world-ledger/views/views/base";
import { useId } from "react";

import { Avatar } from "../avatar";
import { RefLink } from "../peek/ref-link";

// A past tie is drawn at a third of a line's strength (design.md §7.3).
const PAST_SHARE = 3;

/** Disputed ties are dashed; ties from reference data, which no claim states, are dotted. */
const edgeDash = (e: RelationView): string | undefined => {
  if (e.standing === "disputed") {
    return "4 3";
  }
  return e.basis === "claims" ? undefined : "1 3";
};

// How a web is drawn once laid out: lines, their labels, and faces. The interaction state (what is
// in focus) comes from network.tsx.

const LABEL_HALO =
  "[text-shadow:0_0_4px_var(--rd-tile),0_0_2px_var(--rd-tile),0_0_1px_var(--rd-tile)]";
// A name hangs 4px from its face on the side placeNames chose (design.md §7.3).
const NAME_AT: Record<NameSide, string> = {
  below: "top-full left-1/2 mt-1 -translate-x-1/2 text-center",
  above: "bottom-full left-1/2 mb-1 -translate-x-1/2 text-center",
  right: "left-full top-1/2 ml-1 -translate-y-1/2 text-left",
  left: "right-full top-1/2 mr-1 -translate-y-1/2 text-right",
};
const LIT_STROKE = 1.75;
const STROKE = 1.25;
const CENTER_SCALE = 1.25;

export const faceSize = (avatar: number, center: boolean): number =>
  center ? Math.round(avatar * CENTER_SCALE) : avatar;

export const Edges = ({
  edges,
  positions,
  width,
  height,
  gap,
  focused,
  lit,
}: {
  edges: readonly RelationView[];
  positions: Map<string, Point>;
  width: number;
  height: number;
  gap: number;
  focused: boolean;
  lit: (e: RelationView) => boolean;
}) => {
  const arrow = useId();
  return (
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
        const [from, to] = trimEdge(a, b, gap);
        const on = lit(e);
        return (
          <line
            key={e.id}
            x1={from.x}
            y1={from.y}
            x2={to.x}
            y2={to.y}
            stroke={on ? "var(--rd-accent)" : "var(--rd-ink-3)"}
            strokeOpacity={
              edgeOpacity(focused, on) / (e.past && !on ? PAST_SHARE : 1)
            }
            strokeWidth={on ? LIT_STROKE : STROKE}
            strokeDasharray={edgeDash(e)}
            strokeLinecap={e.basis === "claims" ? undefined : "round"}
            markerEnd={on ? `url(#${arrow})` : undefined}
          />
        );
      })}
    </svg>
  );
};

/** A relation's name at the middle of its line; it previews the relation's claims. */
export const EdgeLabel = ({
  edge,
  at,
  lit,
  still,
}: {
  edge: RelationView;
  at: Point;
  lit: boolean;
  still: boolean;
}) => {
  const label = (
    <>
      {relationName(edge.type)}
      {edge.standing === "disputed" && (
        <span className="text-st-disputed-text"> · disputed</span>
      )}
      {pastNote(edge) && (
        <span className="text-rd-ink-3"> · {pastNote(edge)}</span>
      )}
    </>
  );
  const place = cn(
    "rd-glass rd-footnote absolute -translate-x-1/2 -translate-y-1/2 rounded-full px-2 py-0.5 whitespace-nowrap shadow-[0_0_0_0.5px_var(--rd-hair-2)]",
    lit ? "text-rd-ink z-20" : "text-rd-ink-2 z-10"
  );
  return still ? (
    <span
      className={cn(place, "pointer-events-none")}
      style={{ left: at.x, top: at.y }}
    >
      {label}
    </span>
  ) : (
    <span className={place} style={{ left: at.x, top: at.y }}>
      <RefLink
        target={{ type: "relation", id: edge.id, subjectId: edge.subject.id }}
        plain
        className="pointer-events-auto rounded-full hover:underline"
      >
        <span className="sr-only">
          {edge.subject.name} {relationName(edge.type)} {edge.object.name}:{" "}
        </span>
        {label}
      </RefLink>
    </span>
  );
};

export const NodeFace = ({
  node,
  avatar,
  center,
  dim = false,
  side = "below",
}: {
  node: EntityChip;
  avatar: number;
  center: boolean;
  // Out of focus: the face fades and the name greys, but every name stays readable at 4.5:1.
  dim?: boolean;
  // Where the name sits; null leaves it off the picture, never from speech (design.md §7.3).
  side?: NameSide | null;
}) => (
  <>
    <Avatar
      name={node.name}
      image={node.image}
      size={faceSize(avatar, center)}
      className={cn(
        "transition-opacity duration-150",
        center &&
          "ring-rd-accent ring-2 ring-offset-2 ring-offset-[var(--rd-tile)]",
        dim &&
          (node.image
            ? "opacity-30"
            : "text-rd-ink-3 bg-transparent shadow-[0_0_0_0.5px_var(--rd-hair-2)]")
      )}
    />
    <span
      className={cn(
        side
          ? cn(
              "rd-footnote absolute line-clamp-2 w-max max-w-[8.5rem] font-semibold",
              NAME_AT[side]
            )
          : "sr-only",
        dim ? "text-rd-ink-3 font-medium" : "text-rd-ink",
        LABEL_HALO
      )}
    >
      {node.name}
    </span>
  </>
);

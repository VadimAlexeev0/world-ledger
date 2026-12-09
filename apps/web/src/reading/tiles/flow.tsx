import { cn } from "@world-ledger/ui/lib/utils";
import { pastNote, relationName } from "@world-ledger/views/format";
import { layoutFlow, placeFlow } from "@world-ledger/views/geometry/flow";
import type {
  FlowGroup,
  FlowLine,
  FlowMetrics,
  PlacedFlow,
} from "@world-ledger/views/geometry/flow";
import type { EntityChip, RelationView } from "@world-ledger/views/views/base";
import type { TileOf } from "@world-ledger/views/views/blocks";
import { Fragment, useId, useMemo, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

import { Avatar } from "../avatar";
import { RefLink } from "../peek/ref-link";
import { TileTitle } from "./frame";
import type { TileProps } from "./frame";
import { useSize } from "./use-size";

// The flow (design.md §7.3): a web drawn so each relation reads as its sentence, subject on the
// left, object on the right, its name on its line, from the first look. Where a tile is too narrow
// for two names and a relation between them, the same relations become sentence rows.

const FACE = 24;
// Under this width (a phone's tile) the flow drops its faces and tightens, so most webs still fit.
const COMPACT_WIDTH = 480;
const METRICS: Omit<FlowMetrics, "measure"> = {
  face: FACE,
  faceGap: 8,
  port: 2,
  nameMax: 168,
  nameMin: 88,
  partyHeight: 34,
  rowGap: 14,
  rowGapMax: 34,
  stub: 14,
  arrow: 6,
  curve: 48,
  gapMax: 260,
  groupGap: 56,
};
const COMPACT: Omit<FlowMetrics, "measure"> = {
  ...METRICS,
  face: 0,
  faceGap: 0,
  port: 6,
  nameMax: 132,
  nameMin: 104,
  rowGap: 10,
  rowGapMax: 24,
  stub: 6,
  curve: 28,
  gapMax: 200,
  groupGap: 24,
};
// A sentence row: the subject's line, then the relation and object's.
const ROW_HEIGHT = 44;
const ROW_GAP = 10;
const GROUP_GAP = 18;
const FOOT = 28;
// Without a canvas (the server), a name's width is guessed from its length.
const CHAR = 7.2;

const STEPPED_BACK = "opacity-25";

/** A relation's name: ink when its line is lit, and never fainter than `ink-3` (4.5:1). */
const labelTone = (lit: boolean, focused: boolean) => {
  if (lit) {
    return "text-rd-ink";
  }
  return focused ? "text-rd-ink-3" : "text-rd-ink-2";
};

type Measure = FlowMetrics["measure"];

let measuring: { context: CanvasRenderingContext2D; family: string } | null =
  null;

/** A text's width as the browser will set it: names in 13px semibold, relations in 13px. */
const measureText: Measure = (text, kind) => {
  if (!measuring && typeof document !== "undefined") {
    const context = document.createElement("canvas").getContext("2d");
    const family = getComputedStyle(
      document.querySelector(".reader") ?? document.body
    ).fontFamily;
    measuring = context
      ? { context, family: family || "Inter, sans-serif" }
      : null;
  }
  if (!measuring) {
    return text.length * CHAR;
  }
  measuring.context.font = `${kind === "name" ? 600 : 400} 13px ${measuring.family}`;
  return Math.ceil(measuring.context.measureText(text).width) + 1;
};

/** What a relation's line says: its relation, and a disputed or doubtful standing in its colour. */
const standingWord = (r: RelationView) => {
  if (r.standing === "disputed") {
    return "disputed";
  }
  return r.standing === "doubtful" ? "doubtful" : null;
};

const labelText = (relations: readonly RelationView[]) =>
  relations
    .map((r) => {
      const word = standingWord(r) ?? pastNote(r);
      return word ? `${relationName(r.type)} · ${word}` : relationName(r.type);
    })
    .join(" · ");

const RelationName = ({
  relation,
  still,
}: {
  relation: RelationView;
  still: boolean;
}) => {
  const word = standingWord(relation);
  const name = (
    <>
      {relationName(relation.type)}
      {word && (
        <span
          className={
            word === "disputed"
              ? "text-st-disputed-text"
              : "text-st-doubtful-text"
          }
        >
          {` · ${word}`}
        </span>
      )}
      {!word && pastNote(relation) && (
        <span className="text-rd-ink-3">{` · ${pastNote(relation)}`}</span>
      )}
    </>
  );
  return still ? (
    name
  ) : (
    <RefLink
      target={{
        type: "relation",
        id: relation.id,
        subjectId: relation.subject.id,
      }}
      plain
      className="pointer-events-auto rounded hover:underline"
    >
      <span className="sr-only">
        {relation.subject.name} {relationName(relation.type)}{" "}
        {relation.object.name}:{" "}
      </span>
      {name}
    </RefLink>
  );
};

const PartyName = ({
  party,
  still,
  children,
}: {
  party: EntityChip;
  still: boolean;
  children: ReactNode;
}) =>
  still ? (
    children
  ) : (
    <RefLink
      target={{ type: "entity", id: party.id }}
      plain
      className="pointer-events-auto rounded-lg hover:underline"
    >
      {children}
    </RefLink>
  );

const Face = ({
  party,
  size,
  center,
}: {
  party: EntityChip;
  size: number;
  center: boolean;
}) => (
  <Avatar
    name={party.name}
    image={party.image}
    size={size}
    className={cn(
      "shrink-0",
      center &&
        "ring-rd-accent ring-2 ring-offset-2 ring-offset-[var(--rd-tile)]"
    )}
  />
);

interface Drawn {
  groups: FlowGroup[];
  placed: PlacedFlow | null;
  shown: RelationView[];
  height: number;
}

const rowsHeight = (groups: readonly FlowGroup[], relations: number) =>
  relations * ROW_HEIGHT +
  (relations - groups.length) * ROW_GAP +
  (groups.length - 1) * GROUP_GAP;

/**
 * The flow for the room there is: every relation if they fit, else the most important that do (the
 * rest are counted below). Too narrow for the flow, sentence rows.
 */
const drawFlow = (
  nodes: readonly EntityChip[],
  edges: readonly RelationView[],
  width: number,
  height: number
): Drawn => {
  const ids = nodes.map((n) => n.id);
  const names = new Map(nodes.map((n) => [n.id, n.name]));
  let last: Drawn | null = null;
  for (let count = edges.length; count > 0; count -= 1) {
    // Leaving some out costs a line to say so.
    const room = count === edges.length ? height : height - FOOT;
    const shown = edges.slice(0, count);
    const groups = layoutFlow(
      ids,
      shown.map((e) => ({
        id: e.id,
        source: e.subject.id,
        target: e.object.id,
      }))
    );
    const byId = new Map(shown.map((e) => [e.id, e]));
    const labels = new Map(
      groups.flatMap((g) =>
        g.lines.map((l) => [
          l.id,
          labelText(l.edges.flatMap((e) => byId.get(e.id) ?? [])),
        ])
      )
    );
    const placed = placeFlow(
      groups,
      names,
      labels,
      width,
      { ...(width < COMPACT_WIDTH ? COMPACT : METRICS), measure: measureText },
      room
    );
    const pairs = new Set(
      shown.map((e) => `${e.subject.id}\u0000${e.object.id}`)
    );
    const needed = placed ? placed.height : rowsHeight(groups, pairs.size);
    last = { groups, placed, shown, height: needed };
    if (needed <= room) {
      return last;
    }
  }
  return last ?? { groups: [], placed: null, shown: [], height: 0 };
};

const RESTING_OPACITY = 0.55;
const PAST_SHARE = 3;

const lineOpacity = (past: boolean): number =>
  past ? RESTING_OPACITY / PAST_SHARE : RESTING_OPACITY;

const lineDash = (dashed: boolean, dotted: boolean): string | undefined => {
  if (dashed) {
    return "4 3";
  }
  return dotted ? "1 3" : undefined;
};

const Lines = ({
  placed,
  lit,
  dashed,
  dotted,
  past,
  focused,
}: {
  placed: PlacedFlow;
  lit: (line: FlowLine) => boolean;
  // A disputed relation's line is dashed.
  dashed: (line: FlowLine) => boolean;
  // A tie from reference data, which no claim states, is dotted (design.md §7.3).
  dotted: (line: FlowLine) => boolean;
  // A past tie is drawn at a third of a line's strength.
  past: (line: FlowLine) => boolean;
  focused: boolean;
}) => {
  const id = useId();
  const marker = (name: string, color: string) => (
    <marker
      id={`${id}-${name}`}
      viewBox="0 0 8 8"
      refX="7"
      refY="4"
      markerWidth="6"
      markerHeight="6"
      orient="auto-start-reverse"
    >
      <path
        d="M0.5 0.5 L7.5 4 L0.5 7.5"
        fill="none"
        stroke={color}
        strokeWidth="1.4"
      />
    </marker>
  );
  return (
    <svg
      width={placed.width}
      height={placed.height}
      className="absolute inset-0 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        {marker("rest", "var(--rd-ink-3)")}
        {marker("lit", "var(--rd-accent)")}
      </defs>
      {placed.lines.map(({ line, path, head: alone }) => {
        const on = lit(line);
        const head = `url(#${id}-${on ? "lit" : "rest"})`;
        return (
          <path
            key={line.id}
            d={path}
            fill="none"
            stroke={on ? "var(--rd-accent)" : "var(--rd-ink-3)"}
            strokeOpacity={on ? 1 : lineOpacity(past(line))}
            strokeWidth={on ? 1.75 : 1.25}
            strokeDasharray={lineDash(dashed(line), dotted(line))}
            strokeLinecap={dotted(line) ? "round" : undefined}
            markerEnd={
              alone && line.edges.some((e) => !e.reversed) ? head : undefined
            }
            markerStart={line.edges.some((e) => e.reversed) ? head : undefined}
            className={cn(
              "transition-opacity duration-150",
              focused && !on && STEPPED_BACK
            )}
          />
        );
      })}
    </svg>
  );
};

const FlowDrawing = ({
  placed,
  parties,
  relations,
  center,
  still,
}: {
  placed: PlacedFlow;
  parties: ReadonlyMap<string, EntityChip>;
  relations: ReadonlyMap<string, RelationView>;
  center: string | null;
  still: boolean;
}) => {
  const [focus, setFocus] = useState<string | null>(null);
  const lit = (line: FlowLine) =>
    focus !== null && (line.source === focus || line.target === focus);
  const near = new Set(
    placed.lines
      .filter(({ line }) => lit(line))
      .flatMap(({ line }) => [line.source, line.target])
  );
  const focused = focus !== null;
  return (
    <div
      className="relative"
      style={{ width: placed.width, height: placed.height }}
    >
      <Lines
        placed={placed}
        lit={lit}
        dashed={(line) =>
          line.edges.some((e) => relations.get(e.id)?.standing === "disputed")
        }
        dotted={(line) =>
          line.edges.every((e) => relations.get(e.id)?.basis !== "claims")
        }
        past={(line) => line.edges.every((e) => relations.get(e.id)?.past)}
        focused={focused}
      />
      {placed.lines.map(({ line, label, labelWidth, align }) => {
        const style: CSSProperties = {
          top: label.y,
          maxWidth: labelWidth + 1,
          ...(align === "start" && { left: label.x }),
          ...(align === "end" && { right: placed.width - label.x }),
          ...(align === "middle" && { left: label.x }),
        };
        return (
          <span
            key={`label-${line.id}`}
            className={cn(
              "rd-footnote absolute -translate-y-1/2 truncate whitespace-nowrap transition-opacity duration-150",
              align === "middle" &&
                "-translate-x-1/2 [text-shadow:0_0_4px_var(--rd-tile),0_0_2px_var(--rd-tile)]",
              labelTone(lit(line), focused)
            )}
            style={style}
          >
            {line.edges.map((e, i) => {
              const relation = relations.get(e.id);
              return relation ? (
                <Fragment key={e.id}>
                  {i > 0 && " · "}
                  <RelationName relation={relation} still={still} />
                </Fragment>
              ) : null;
            })}
          </span>
        );
      })}
      {placed.parties.map((p) => {
        const party = parties.get(p.id);
        if (!party) {
          return null;
        }
        const dim = focused && p.id !== focus && !near.has(p.id);
        const hover = still
          ? {}
          : {
              onPointerEnter: () => setFocus(p.id),
              onPointerLeave: () => setFocus(null),
              onFocus: () => setFocus(p.id),
              onBlur: () => setFocus(null),
            };
        return (
          <div
            key={p.id}
            {...hover}
            className={cn(
              "absolute flex -translate-y-1/2 items-center gap-2",
              p.faceLast && "flex-row-reverse text-right"
            )}
            style={{ left: p.x, top: p.y, width: p.width }}
          >
            {p.width > p.nameWidth && (
              <Face party={party} size={FACE} center={p.id === center} />
            )}
            <PartyName party={party} still={still}>
              <span
                className={cn(
                  "rd-label line-clamp-2 transition-colors duration-150",
                  dim ? "text-rd-ink-3" : "text-rd-ink"
                )}
                style={{ maxWidth: p.nameWidth + 1 }}
              >
                {party.name}
              </span>
            </PartyName>
          </div>
        );
      })}
    </div>
  );
};

/** A group's relations as sentences: one per subject and object, its relations joined. */
const pairsOf = (
  g: FlowGroup,
  relations: ReadonlyMap<string, RelationView>
): RelationView[][] => {
  const pairs = new Map<string, RelationView[]>();
  for (const l of g.lines) {
    for (const e of l.edges) {
      const r = relations.get(e.id);
      if (r) {
        const key = `${r.subject.id}\u0000${r.object.id}`;
        pairs.set(key, [...(pairs.get(key) ?? []), r]);
      }
    }
  }
  return [...pairs.values()];
};

/** The same relations as sentences, in the flow's groups, for a narrow tile. */
const SentenceRows = ({
  groups,
  relations,
  center,
  still,
}: {
  groups: readonly FlowGroup[];
  relations: ReadonlyMap<string, RelationView>;
  center: string | null;
  still: boolean;
}) => {
  const tone = (id: string) =>
    id === center ? "text-rd-accent" : "text-rd-ink";
  return (
    <div className="flex flex-col" style={{ gap: GROUP_GAP }}>
      {groups.map((g) => (
        <ul
          key={g.lines[0]?.id}
          className="flex flex-col"
          style={{ gap: ROW_GAP }}
        >
          {pairsOf(g, relations).map((pair) => {
            const [first] = pair;
            if (!first) {
              return null;
            }
            return (
              <li
                key={first.id}
                className="relative"
                style={{ minHeight: ROW_HEIGHT }}
              >
                <PartyName party={first.subject} still={still}>
                  <span
                    className={cn(
                      "rd-label line-clamp-2",
                      tone(first.subject.id)
                    )}
                  >
                    {first.subject.name}
                  </span>
                </PartyName>
                <div className="mt-1 flex items-baseline gap-1.5">
                  {/* The hook from the subject to its relation. */}
                  <svg
                    aria-hidden="true"
                    width="12"
                    height="12"
                    className="shrink-0 self-start"
                  >
                    <path
                      d="M3.5 0 V5 Q3.5 9 7.5 9 H12"
                      fill="none"
                      stroke="var(--rd-ink-3)"
                      strokeOpacity="0.55"
                      strokeWidth="1.25"
                    />
                  </svg>
                  <span className="rd-footnote text-rd-ink-2 shrink-0 whitespace-nowrap">
                    {pair.map((r, i) => (
                      <Fragment key={r.id}>
                        {i > 0 && " · "}
                        <RelationName relation={r} still={still} />
                      </Fragment>
                    ))}
                  </span>
                  <PartyName party={first.object} still={still}>
                    <span
                      className={cn(
                        "rd-label line-clamp-2",
                        tone(first.object.id)
                      )}
                    >
                      {first.object.name}
                    </span>
                  </PartyName>
                </div>
              </li>
            );
          })}
        </ul>
      ))}
    </div>
  );
};

/**
 * Who stands where, read at a glance. It fills its box: in a tile, the room under the title; in a
 * sheet (`natural`), the width, at the height the drawing needs.
 */
export const RelationFlow = ({
  nodes,
  edges,
  center = null,
  still = false,
  natural = false,
  className,
}: {
  nodes: readonly EntityChip[];
  edges: readonly RelationView[];
  center?: string | null;
  still?: boolean;
  natural?: boolean;
  className?: string;
}) => {
  const [ref, { width, height }] = useSize<HTMLDivElement>();
  // The centre leads, so the layout breaks its ties around it.
  const ordered = useMemo(
    () =>
      center
        ? [
            ...nodes.filter((n) => n.id === center),
            ...nodes.filter((n) => n.id !== center),
          ]
        : nodes,
    [nodes, center]
  );
  const drawn = useMemo(
    () =>
      width > 0
        ? drawFlow(
            ordered,
            edges,
            width,
            natural ? Number.POSITIVE_INFINITY : height
          )
        : null,
    [ordered, edges, width, height, natural]
  );
  const parties = useMemo(
    () =>
      new Map(
        [...nodes, ...edges.flatMap((e) => [e.subject, e.object])].map((n) => [
          n.id,
          n,
        ])
      ),
    [nodes, edges]
  );
  const relations = useMemo(
    () => new Map(edges.map((e) => [e.id, e])),
    [edges]
  );
  const more = drawn ? edges.length - drawn.shown.length : 0;
  return (
    <div
      ref={ref}
      className={cn(natural ? "relative w-full" : "absolute", className)}
      style={natural && drawn ? { height: drawn.height } : undefined}
    >
      {drawn && (
        <div
          className={cn(
            "flex h-full flex-col items-center",
            // A drawing is centred (design.md §6); rows of sentences read from the top, as the
            // news tile does, where centring left a band of empty tile above four rows (9 Dec).
            !natural && drawn.placed && "justify-center"
          )}
        >
          {drawn.placed ? (
            <FlowDrawing
              placed={drawn.placed}
              parties={parties}
              relations={relations}
              center={center}
              still={still}
            />
          ) : (
            <div className="w-full">
              <SentenceRows
                groups={drawn.groups}
                relations={relations}
                center={center}
                still={still}
              />
            </div>
          )}
          {more > 0 && (
            <p className="rd-footnote text-rd-ink-3 mt-3">
              {more === 1 ? "1 more relation" : `${more} more relations`}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

/** A web's tile: its title, and the flow in the room beneath. */
export const FlowTile = ({ content, still }: TileProps<TileOf<"actors">>) => (
  <div className="relative h-full">
    <TileTitle className="absolute top-4 left-5">{content.caption}</TileTitle>
    <RelationFlow
      nodes={content.nodes}
      edges={content.edges}
      center={content.center}
      still={still}
      className="inset-x-5 top-12 bottom-5"
    />
  </div>
);

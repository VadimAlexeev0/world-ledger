import {
  filterGraph,
  relationTypesIn,
  timeSpanOf,
} from "@world-ledger/reader/graph-filter";
import { standings } from "@world-ledger/reader/standing";
import type { Standing } from "@world-ledger/reader/standing";
import type { GraphView } from "@world-ledger/reader/views/entity";
import { useMemo, useState } from "react";

import { usePhone } from "../data/columns";
import { useNow } from "../data/now";
import { useGraphView } from "../data/views";
import {
  ErrorState,
  NotFoundState,
  SkeletonLines,
  isNotFound,
} from "../states";
import { Network } from "../tiles/network";
import { useVisit } from "../trail";
import {
  ReachControl,
  StandingFilter,
  TimeScrubber,
  TypeFilter,
} from "./graph-filters";
import { CenterCard, FocusedRelation, RelationList } from "./graph-panel";

// The web sits full bleed; the panel floats over its left side. On a phone the panel sits along
// the bottom, up to --rd-graph-sheet tall, and the web takes the room above it, keeping half a
// long name's width clear at each side and two lines of name below the lowest face.
const WIDE_INSETS = { top: 96, right: 96, bottom: 96, left: 440 };
const PHONE_INSETS = { top: 48, right: 64, bottom: 56, left: 64 };

const toggled = <T,>(set: ReadonlySet<T>, value: T): Set<T> => {
  const next = new Set(set);
  if (next.has(value)) {
    next.delete(value);
  } else {
    next.add(value);
  }
  return next;
};

export interface GraphRoute {
  center: string | undefined;
  depth: number;
  relation: string | undefined;
  onChange: (next: {
    center?: string;
    depth?: number;
    relation?: string;
  }) => void;
}

const Explorer = ({
  graph,
  route,
}: {
  graph: GraphView;
  route: GraphRoute;
}) => {
  const now = useNow();
  const phone = usePhone();
  const [shown, setShown] = useState<ReadonlySet<Standing>>(new Set(standings));
  const [types, setTypes] = useState<ReadonlySet<string> | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const center = graph.center.id;
  useVisit(`/graph?center=${center}`, `Graph: ${graph.center.name}`);
  const view = useMemo(
    () => filterGraph(graph, { standings: shown, types, at }),
    [graph, shown, types, at]
  );
  const span = useMemo(() => timeSpanOf(graph.edges, now), [graph, now]);
  const own = view.edges.filter(
    (e) => e.subject.id === center || e.object.id === center
  );
  const focus = graph.edges.find((e) => e.id === route.relation) ?? null;
  const recentre = (id: string) =>
    route.onChange({ center: id, relation: undefined });
  return (
    <div className="bg-rd-bg relative h-[calc(100svh-3rem)] overflow-hidden">
      <div className="tablet:bottom-0 absolute inset-x-0 top-0 bottom-[calc(var(--rd-graph-sheet)+0.5rem)] [--rd-tile:var(--rd-bg)]">
        <Network
          nodes={view.nodes}
          edges={view.edges}
          center={center}
          avatar={phone ? 34 : 40}
          focusRelation={focus?.id ?? null}
          settled={graph.positions}
          onSelect={recentre}
          insets={phone ? PHONE_INSETS : WIDE_INSETS}
        />
      </div>
      <aside
        aria-label="Graph controls"
        className="rd-glass rounded-rd-tile tablet:top-4 tablet:right-auto tablet:bottom-4 tablet:left-4 tablet:max-h-none tablet:w-[var(--rd-graph-panel)] tablet:overflow-hidden absolute inset-x-2 bottom-2 flex max-h-[var(--rd-graph-sheet)] flex-col overflow-y-auto shadow-[var(--rd-shadow)]"
      >
        <div className="tablet:p-6 p-5">
          <CenterCard center={graph.center} />
          <ReachControl
            depth={graph.depth}
            onDepth={(depth) => route.onChange({ depth })}
          />
          <StandingFilter
            shown={shown}
            onToggle={(s) => setShown((v) => toggled(v, s))}
          />
          <TypeFilter
            types={relationTypesIn(graph.edges)}
            chosen={types}
            onToggle={(t) =>
              setTypes((v) => {
                const next = toggled(v ?? new Set<string>(), t);
                return next.size === 0 ? null : next;
              })
            }
            onAll={() => setTypes(null)}
          />
          {span && <TimeScrubber span={span} at={at} onAt={setAt} />}
          {focus && (
            <FocusedRelation
              relation={focus}
              onClear={() => route.onChange({ relation: undefined })}
            />
          )}
        </div>
        <div className="border-rd-hair tablet:min-h-0 tablet:flex-1 tablet:overflow-y-auto tablet:px-6 border-t px-5 py-4">
          <RelationList
            relations={own}
            center={center}
            focused={focus?.id ?? null}
            onRecentre={recentre}
            onFocus={(id) =>
              route.onChange({
                relation: id === route.relation ? undefined : id,
              })
            }
          />
        </div>
      </aside>
    </div>
  );
};

/** The graph explorer (AGENT-LOOP-PLAN.md §3.7): the web around one entity, filtered at will. */
export const GraphPage = ({ route }: { route: GraphRoute }) => {
  const query = useGraphView(route.center, route.depth);
  if (query.data) {
    return <Explorer graph={query.data} route={route} />;
  }
  if (query.error) {
    return (
      <div className="rd-page">
        {isNotFound(query.error) ? (
          <NotFoundState
            title="Nothing to draw"
            sentence="The ledger holds no relations around this entry yet."
          />
        ) : (
          <ErrorState
            what="graph"
            onRetry={() => {
              query.refetch();
            }}
          />
        )}
      </div>
    );
  }
  return (
    <div aria-busy="true" className="relative h-[calc(100svh-3rem)]">
      <output className="sr-only">Loading the graph</output>
      <div className="rd-glass rounded-rd-tile tablet:top-4 tablet:right-auto tablet:bottom-4 tablet:left-4 tablet:w-[var(--rd-graph-panel)] absolute inset-x-2 bottom-2 p-6">
        <SkeletonLines lines={2} className="rd-title-3" />
      </div>
    </div>
  );
};

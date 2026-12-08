import { createFileRoute } from "@tanstack/react-router";
import { useCallback } from "react";

import { preload } from "@/lib/preload";
import { optionalInt, optionalText } from "@/lib/search-params";
import { usePhone } from "@/reading/data/columns";
import { GraphPage } from "@/reading/pages/graph";
import type { GraphRoute } from "@/reading/pages/graph";

// The reach the explorer opens at when the address names none. On a phone a dense web's names
// overlap at 2 steps, so it opens at 1 until names avoid each other (owner, 21 Oct; design.md §5.2).
const DEFAULT_DEPTH = 2;
const PHONE_DEPTH = 1;

const Graph = () => {
  const phone = usePhone();
  const {
    center,
    depth = phone ? PHONE_DEPTH : DEFAULT_DEPTH,
    relation,
  } = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback<GraphRoute["onChange"]>(
    (next) => navigate({ search: (prev) => ({ ...prev, ...next }) }),
    [navigate]
  );
  return <GraphPage route={{ center, depth, relation, onChange }} />;
};

export const Route = createFileRoute("/_reader/graph")({
  // The centre, the reach and a focused relation are all in the address.
  validateSearch: (
    search: Record<string, unknown>
  ): { center?: string; depth?: number; relation?: string } => ({
    center: optionalText(search.center),
    depth: optionalInt(search.depth, 1, 3),
    relation: optionalText(search.relation),
  }),
  loaderDeps: ({ search: { center, depth } }) => ({ center, depth }),
  // The server cannot tell a phone, so it draws the wider reach; a phone narrows it on arrival.
  loader: ({ context: { queryClient, orpc }, deps }) =>
    preload(
      queryClient.prefetchQuery(
        orpc.reader.graph.queryOptions({
          input: { center: deps.center, depth: deps.depth ?? DEFAULT_DEPTH },
        })
      )
    ),
  component: Graph,
});

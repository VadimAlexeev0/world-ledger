import { createFileRoute } from "@tanstack/react-router";
import { useCallback } from "react";
import { z } from "zod";

import { GraphPage } from "@/reader/pages/graph";
import type { GraphRoute } from "@/reader/pages/graph";

const DEFAULT_DEPTH = 2;

const Graph = () => {
  const { center, depth = DEFAULT_DEPTH, relation } = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback<GraphRoute["onChange"]>(
    (next) => navigate({ search: (prev) => ({ ...prev, ...next }) }),
    [navigate]
  );
  return <GraphPage route={{ center, depth, relation, onChange }} />;
};

export const Route = createFileRoute("/_auth/graph")({
  // The centre, the reach and a focused relation are all in the address.
  validateSearch: z.object({
    center: z.string().optional(),
    depth: z.number().int().min(1).max(3).optional(),
    relation: z.string().optional(),
  }),
  component: Graph,
});

import { createFileRoute } from "@tanstack/react-router";
import { useCallback } from "react";
import { z } from "zod";

import { usePhone } from "@/reader/data/columns";
import { GraphPage } from "@/reader/pages/graph";
import type { GraphRoute } from "@/reader/pages/graph";

// The reach the explorer opens at when the address names none. On a phone a dense web's names
// overlap at 2 steps, so it opens at 1 until names avoid each other (owner, 21 Oct; DESIGN.md §5.2).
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

export const Route = createFileRoute("/_auth/graph")({
  // The centre, the reach and a focused relation are all in the address.
  validateSearch: z.object({
    center: z.string().optional(),
    depth: z.number().int().min(1).max(3).optional(),
    relation: z.string().optional(),
  }),
  component: Graph,
});

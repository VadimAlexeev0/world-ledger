import { createFileRoute } from "@tanstack/react-router";
import { useCallback } from "react";
import { z } from "zod";

import { SearchPage } from "@/reader/pages/search";

const Search = () => {
  const { q = "" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const onQuery = useCallback(
    (next: string) => navigate({ search: { q: next }, replace: true }),
    [navigate]
  );
  return <SearchPage q={q} onQuery={onQuery} />;
};

export const Route = createFileRoute("/_auth/search")({
  validateSearch: z.object({ q: z.string().max(200).optional() }),
  component: Search,
});

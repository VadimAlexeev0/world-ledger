import { createFileRoute } from "@tanstack/react-router";
import { useCallback } from "react";

import { optionalText } from "@/lib/search-params";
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
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({
    q: optionalText(search.q, 200),
  }),
  component: Search,
});

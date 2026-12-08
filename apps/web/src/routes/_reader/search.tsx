import { createFileRoute } from "@tanstack/react-router";
import { ftsQuery } from "@world-ledger/views/search";
import { useCallback } from "react";

import { preload } from "@/lib/preload";
import { optionalText } from "@/lib/search-params";
import { SearchPage } from "@/reading/pages/search";

const Search = () => {
  const { q = "" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const onQuery = useCallback(
    (next: string) => navigate({ search: { q: next }, replace: true }),
    [navigate]
  );
  return <SearchPage q={q} onQuery={onQuery} />;
};

export const Route = createFileRoute("/_reader/search")({
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({
    q: optionalText(search.q, 200),
  }),
  loaderDeps: ({ search: { q } }) => ({ q }),
  loader: ({ context: { queryClient, orpc }, deps: { q } }) =>
    q && ftsQuery(q) !== null
      ? preload(
          queryClient.prefetchQuery(
            orpc.reader.search.queryOptions({ input: { q, full: true } })
          )
        )
      : undefined,
  component: Search,
});

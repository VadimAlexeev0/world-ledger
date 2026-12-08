import { createFileRoute } from "@tanstack/react-router";

import { preload } from "@/lib/preload";
import { optionalInt } from "@/lib/search-params";
import { EntityPage } from "@/reading/pages/entity";

const Entity = () => {
  const { id } = Route.useParams();
  const { open } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <EntityPage
      id={id}
      open={open}
      onOpen={(block) =>
        navigate({ search: { open: block }, resetScroll: false })
      }
    />
  );
};

export const Route = createFileRoute("/_reader/entities/$id")({
  validateSearch: (search: Record<string, unknown>): { open?: number } => ({
    open: optionalInt(search.open, 0),
  }),
  loader: ({ context: { queryClient, orpc }, params }) =>
    preload(
      queryClient.prefetchQuery(
        orpc.reader.entity.queryOptions({ input: { id: params.id } })
      )
    ),
  component: Entity,
});

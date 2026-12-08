import { createFileRoute } from "@tanstack/react-router";

import { preload } from "@/lib/preload";
import { optionalInt } from "@/lib/search-params";
import { TopicPage } from "@/reading/pages/topic";

const Topic = () => {
  const { id } = Route.useParams();
  const { open } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <TopicPage
      id={id}
      open={open}
      onOpen={(block) =>
        navigate({ search: { open: block }, resetScroll: false })
      }
    />
  );
};

export const Route = createFileRoute("/_reader/topics/$id")({
  validateSearch: (search: Record<string, unknown>): { open?: number } => ({
    open: optionalInt(search.open, 0),
  }),
  loader: ({ context: { queryClient, orpc }, params }) =>
    preload(
      queryClient.prefetchQuery(
        orpc.reader.topic.queryOptions({ input: { id: params.id } })
      )
    ),
  component: Topic,
});

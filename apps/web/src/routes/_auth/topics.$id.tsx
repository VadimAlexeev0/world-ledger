import { createFileRoute } from "@tanstack/react-router";

import { optionalInt } from "@/lib/search-params";
import { TopicPage } from "@/reader/pages/topic";

const Topic = () => {
  const { id } = Route.useParams();
  const { open } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <TopicPage
      id={id}
      open={open}
      onOpen={(block) => navigate({ search: { open: block } })}
    />
  );
};

export const Route = createFileRoute("/_auth/topics/$id")({
  validateSearch: (search: Record<string, unknown>): { open?: number } => ({
    open: optionalInt(search.open, 0),
  }),
  component: Topic,
});

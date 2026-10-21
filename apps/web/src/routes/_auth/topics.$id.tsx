import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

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
  validateSearch: z.object({ open: z.number().int().min(0).optional() }),
  component: Topic,
});

import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { EntityPage } from "@/reader/pages/entity";

const Entity = () => {
  const { id } = Route.useParams();
  const { open } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <EntityPage
      id={id}
      open={open}
      onOpen={(block) => navigate({ search: { open: block } })}
    />
  );
};

export const Route = createFileRoute("/_auth/entities/$id")({
  validateSearch: z.object({ open: z.number().int().min(0).optional() }),
  component: Entity,
});

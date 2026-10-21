import { createFileRoute } from "@tanstack/react-router";

import { optionalInt } from "@/lib/search-params";
import { StoryPage } from "@/reader/pages/story";

const Story = () => {
  const { id } = Route.useParams();
  const { open } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <StoryPage
      id={id}
      open={open}
      onOpen={(block) => navigate({ search: { open: block }, hash: undefined })}
    />
  );
};

export const Route = createFileRoute("/_auth/stories/$id")({
  // An open sheet is part of the address (?open=<block>), so it survives a reload and can be shared.
  validateSearch: (search: Record<string, unknown>): { open?: number } => ({
    open: optionalInt(search.open, 0),
  }),
  component: Story,
});

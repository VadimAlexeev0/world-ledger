import { createFileRoute } from "@tanstack/react-router";

import { preload } from "@/lib/preload";
import { optionalInt } from "@/lib/search-params";
import { StoryPage } from "@/reading/pages/story";

const Story = () => {
  const { id } = Route.useParams();
  const { open } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <StoryPage
      id={id}
      open={open}
      onOpen={(block) =>
        navigate({
          search: { open: block },
          hash: undefined,
          resetScroll: false,
        })
      }
    />
  );
};

export const Route = createFileRoute("/_reader/stories/$id")({
  // An open sheet is part of the address (?open=<block>), so it survives a reload and can be shared.
  // Opening and closing one keep the page's scroll: the reader returns to where they were.
  validateSearch: (search: Record<string, unknown>): { open?: number } => ({
    open: optionalInt(search.open, 0),
  }),
  loader: ({ context: { queryClient, orpc }, params }) =>
    preload(
      queryClient.prefetchQuery(
        orpc.reader.story.queryOptions({ input: { id: params.id } })
      )
    ),
  component: Story,
});

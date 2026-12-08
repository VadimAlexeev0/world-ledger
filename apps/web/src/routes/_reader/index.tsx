import { createFileRoute } from "@tanstack/react-router";

import { preload } from "@/lib/preload";
import { HomePage } from "@/reading/pages/home";

export const Route = createFileRoute("/_reader/")({
  loader: ({ context: { queryClient, orpc } }) =>
    preload(
      Promise.all([
        queryClient.prefetchQuery(orpc.reader.home.queryOptions()),
        queryClient.prefetchQuery(orpc.reader.status.queryOptions()),
      ])
    ),
  component: HomePage,
});

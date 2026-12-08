import { createFileRoute } from "@tanstack/react-router";

import { preload } from "@/lib/preload";
import { HomePage } from "@/reading/pages/home";

export const Route = createFileRoute("/_auth/")({
  loader: ({ context: { queryClient, orpc } }) =>
    preload(queryClient.prefetchQuery(orpc.reader.home.queryOptions())),
  component: HomePage,
});

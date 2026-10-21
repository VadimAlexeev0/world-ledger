import { createFileRoute } from "@tanstack/react-router";

import { preload } from "@/lib/preload";
import { ConsolePage } from "@/reader/pages/console";

export const Route = createFileRoute("/_auth/console")({
  loader: ({ context: { queryClient, orpc } }) =>
    preload(queryClient.prefetchQuery(orpc.owner.console.view.queryOptions())),
  component: ConsolePage,
});

import { createFileRoute } from "@tanstack/react-router";

import { preload } from "@/lib/preload";
import { MethodPage } from "@/reading/pages/method";

export const Route = createFileRoute("/_reader/method")({
  loader: ({ context: { queryClient, orpc } }) =>
    preload(queryClient.prefetchQuery(orpc.reader.method.queryOptions())),
  component: MethodPage,
});

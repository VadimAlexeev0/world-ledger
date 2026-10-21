import { createFileRoute } from "@tanstack/react-router";

import { ConsolePage } from "@/reader/pages/console";

export const Route = createFileRoute("/_auth/console")({
  component: ConsolePage,
});

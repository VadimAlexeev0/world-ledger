import { createFileRoute } from "@tanstack/react-router";

import { MethodPage } from "@/reader/pages/method";

export const Route = createFileRoute("/_auth/method")({
  component: MethodPage,
});

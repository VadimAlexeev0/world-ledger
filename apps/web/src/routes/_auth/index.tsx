import { createFileRoute, redirect } from "@tanstack/react-router";

// The reader is built at /next and moves here at cut-over (AGENT-LOOP-PLAN.md §11.4).
export const Route = createFileRoute("/_auth/")({
  beforeLoad: () => {
    throw redirect({ to: "/next" });
  },
});

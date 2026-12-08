import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import { authClient } from "@/lib/auth-client";
import { readerHeaders } from "@/lib/forward";
import { useFeed } from "@/lib/use-feed";
import { ReaderShell } from "@/reading/shell/shell";

// The reader, for signed-in readers: its pages live under this layout at / (AGENT-LOOP-PLAN.md
// §11.4). They are drawn on the server with the reader's own session, then hydrate (§11.2).
const ReaderLayout = () => {
  useFeed();
  return (
    <ReaderShell>
      <Outlet />
    </ReaderShell>
  );
};

export const Route = createFileRoute("/_auth")({
  component: ReaderLayout,
  beforeLoad: async () => {
    const session = await authClient.getSession({
      fetchOptions: { headers: readerHeaders() },
    });
    if (!session.data) {
      throw redirect({
        to: "/login",
      });
    }
    return { session };
  },
});

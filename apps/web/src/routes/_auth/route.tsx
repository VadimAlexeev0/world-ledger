import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import { authClient } from "@/lib/auth-client";
import { useFeed } from "@/lib/use-feed";
import { ReaderShell } from "@/reader/shell/shell";

// The reader, for signed-in readers: its pages live under this layout at / (AGENT-LOOP-PLAN.md
// §11.4).
const ReaderLayout = () => {
  useFeed();
  return (
    <ReaderShell>
      <Outlet />
    </ReaderShell>
  );
};

export const Route = createFileRoute("/_auth")({
  ssr: false,
  component: ReaderLayout,
  beforeLoad: async () => {
    const session = await authClient.getSession();
    if (!session.data) {
      throw redirect({
        to: "/login",
      });
    }
    return { session };
  },
});

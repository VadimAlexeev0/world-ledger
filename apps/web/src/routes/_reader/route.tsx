import { Outlet, createFileRoute } from "@tanstack/react-router";

import { useFeed } from "@/lib/use-feed";
import { loadViewer } from "@/lib/viewer";
import { ReaderShell } from "@/reading/shell/shell";

// The reader: its pages live under this layout at /. Anyone may read them, signed in or not; they
// are drawn on the server, as the owner sees them when the request carries the owner's session,
// then hydrate (architecture.md §7). The console keeps its own door (console.tsx).
const ReaderLayout = () => {
  const { viewer } = Route.useRouteContext();
  useFeed(viewer.signedIn);
  return (
    <ReaderShell viewer={viewer}>
      <Outlet />
    </ReaderShell>
  );
};

export const Route = createFileRoute("/_reader")({
  component: ReaderLayout,
  beforeLoad: async () => ({ viewer: await loadViewer() }),
});

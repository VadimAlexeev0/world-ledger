import { Outlet, createFileRoute } from "@tanstack/react-router";

import { ReaderShell } from "@/reader/shell";

const ReaderLayout = () => (
  <ReaderShell>
    <Outlet />
  </ReaderShell>
);

export const Route = createFileRoute("/_auth/next")({
  component: ReaderLayout,
  head: () => ({ meta: [{ title: "World Ledger" }] }),
});

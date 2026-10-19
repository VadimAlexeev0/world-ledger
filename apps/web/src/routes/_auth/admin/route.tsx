import { useQuery } from "@tanstack/react-query";
import {
  Link,
  Outlet,
  createFileRoute,
  redirect,
} from "@tanstack/react-router";

import { orpc } from "@/utils/orpc";

const tabs = [
  { to: "/admin", label: "Overview", exact: true },
  { to: "/admin/markers", label: "Markers" },
  { to: "/admin/documents", label: "Documents" },
  { to: "/admin/sources", label: "Sources" },
  { to: "/admin/intake", label: "Intake" },
  { to: "/admin/cost", label: "Cost" },
  { to: "/admin/calls", label: "Calls" },
  { to: "/admin/corrections", label: "Corrections" },
  { to: "/admin/evals", label: "Evals" },
  { to: "/admin/versions", label: "Versions" },
  { to: "/admin/users", label: "Users" },
] as const;

// The ledger version the site shows names the console, so the admin knows which one they edit.
const SiteName = () => {
  const site = useQuery(orpc.admin.site.queryOptions());
  return site.data ? (
    <Link
      to="/admin/versions"
      className="text-muted-foreground hover:text-foreground ml-2"
    >
      · {site.data.name}
    </Link>
  ) : null;
};

const AdminLayout = () => (
  <div className="mx-auto w-full max-w-7xl px-4 pt-4 pb-16 sm:px-6">
    <nav
      aria-label="Admin"
      className="border-rule mb-6 overflow-x-auto border-b-2"
    >
      <ul className="flex min-w-max gap-5">
        <li className="smallcaps text-press py-2 pr-2">
          Console
          <SiteName />
        </li>
        {tabs.map((tab) => (
          <li key={tab.to}>
            <Link
              to={tab.to}
              activeOptions={{ exact: "exact" in tab }}
              className="smallcaps text-muted-foreground hover:text-foreground data-[status=active]:border-press data-[status=active]:text-foreground -mb-0.5 block border-b-2 border-transparent py-2"
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
    <Outlet />
  </div>
);

export const Route = createFileRoute("/_auth/admin")({
  beforeLoad: ({ context }) => {
    if (context.session.data?.user.role !== "admin") {
      throw redirect({ to: "/" });
    }
  },
  component: AdminLayout,
});

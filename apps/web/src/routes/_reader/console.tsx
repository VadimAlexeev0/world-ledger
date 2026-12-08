import { createFileRoute, redirect } from "@tanstack/react-router";

import { ConsolePage } from "@/console/page";
import { isConsoleTab } from "@/console/tabs";
import type { ConsoleTab } from "@/console/tabs";
import { preload } from "@/lib/preload";

// The console's first page of each tab, as its hooks ask for it, so the server draws it filled in.
const FIRST_PAGE = { page: 0, size: 50 };

// A playground run's ID, as the address carries it.
const RUN_ID = /^pg_[a-z0-9]+$/u;

const Console = () => {
  const { tab = "overview", run } = Route.useSearch();
  return <ConsolePage tab={tab} {...(run ? { run } : {})} />;
};

export const Route = createFileRoute("/_reader/console")({
  // The one page that needs an account. A signed-in reader who is not the owner gets as far as the
  // page, where the server refuses them and it says so.
  beforeLoad: ({ context: { viewer } }) => {
    if (!viewer.signedIn) {
      throw redirect({ to: "/login" });
    }
  },
  validateSearch: (
    search: Record<string, unknown>
  ): { tab?: ConsoleTab; run?: string } => {
    if (!isConsoleTab(search.tab) || search.tab === "overview") {
      return {};
    }
    const run =
      search.tab === "playground" &&
      typeof search.run === "string" &&
      RUN_ID.test(search.run)
        ? search.run
        : undefined;
    return run ? { tab: search.tab, run } : { tab: search.tab };
  },
  loaderDeps: ({ search: { tab } }) => ({ tab: tab ?? "overview" }),
  loader: ({ context: { queryClient, orpc }, deps: { tab } }) => {
    const api = orpc.owner.console;
    const loads: Record<ConsoleTab, () => Promise<unknown>> = {
      overview: () => queryClient.prefetchQuery(api.overview.queryOptions()),
      queue: () =>
        queryClient.prefetchQuery(
          api.queue.queryOptions({ input: FIRST_PAGE })
        ),
      sources: () => queryClient.prefetchQuery(api.sources.queryOptions()),
      models: () => queryClient.prefetchQuery(api.models.queryOptions()),
      activity: () =>
        queryClient.prefetchQuery(
          api.activity.queryOptions({ input: FIRST_PAGE })
        ),
      quality: () =>
        queryClient.prefetchQuery(
          api.quality.queryOptions({
            input: { markers: FIRST_PAGE, corrections: FIRST_PAGE },
          })
        ),
      // The playground's runs and runs load in the browser: they are the owner's own work.
      playground: () => Promise.resolve(),
      learning: () =>
        queryClient.prefetchQuery(orpc.owner.learning.overview.queryOptions()),
      ledger: () => queryClient.prefetchQuery(api.ledgers.queryOptions()),
    };
    return preload(
      Promise.all([
        queryClient.prefetchQuery(api.status.queryOptions()),
        loads[tab](),
      ])
    );
  },
  component: Console,
});
